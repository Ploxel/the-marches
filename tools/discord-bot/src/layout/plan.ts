import { PermissionFlagsBits } from 'discord.js';
import type {
  CategorySpec, ChannelKind, ChannelSnap, ChannelSpec, GuildSnap, Layout, OverwriteSpec,
  Overwrites, PermName, RoleSnap, RoleSpec,
} from './types';

// ---------- helpers ----------

export const toBits = (names: readonly PermName[] = []): bigint =>
  names.reduce((acc, n) => {
    const bit = PermissionFlagsBits[n];
    if (bit === undefined) throw new Error(`Unknown permission "${n}"`);
    return acc | bit;
  }, 0n);

/** Bits -> names, one name per bit (first alias wins). */
export function bitsToNames(bits: bigint): PermName[] {
  const seen = new Set<bigint>();
  const out: PermName[] = [];
  for (const [name, bit] of Object.entries(PermissionFlagsBits) as [PermName, bigint][]) {
    if (bit === 0n || seen.has(bit)) continue;
    seen.add(bit);
    if ((bits & bit) === bit) out.push(name);
  }
  return out;
}

export const parseColor = (hex?: string): number =>
  hex ? Number.parseInt(hex.replace(/^#/, ''), 16) : 0;
export const formatColor = (n: number): string => `#${n.toString(16).padStart(6, '0')}`;

/** Discord's text-channel name normalisation; also used for case/space-insensitive matching. */
export const normName = (name: string): string =>
  name.trim().toLowerCase().replace(/\s+/g, '-').replace(/-+/g, '-');

export const kindOf = (spec: ChannelSpec): ChannelKind => spec.type ?? 'text';
const isTextLike = (k: ChannelKind) => k === 'text' || k === 'announcement' || k === 'forum';
const kindCompatible = (want: ChannelKind, have: ChannelSnap['kind']) =>
  want === have || ((want === 'text' || want === 'announcement') && (have === 'text' || have === 'announcement'));
/** Discord always lists text-like channels above voice-like ones inside a category. */
export const displayGroup = (k: ChannelSnap['kind']) => (k === 'voice' || k === 'stage' ? 1 : 0);

export const desiredName = (spec: ChannelSpec): string =>
  isTextLike(kindOf(spec)) ? normName(spec.name) : spec.name.trim();

export const bySnapPosition = <T extends { position: number; id: string }>(a: T, b: T) =>
  a.position - b.position || (BigInt(a.id) < BigInt(b.id) ? -1 : 1);

/** Every channel spec in layout order, with its category (null = uncategorized). */
export function allChannelSpecs(layout: Layout): { spec: ChannelSpec; cat: CategorySpec | null }[] {
  return [
    ...(layout.channels ?? []).map((spec) => ({ spec, cat: null })),
    ...layout.categories.flatMap((cat) => cat.channels.map((spec) => ({ spec, cat }))),
  ];
}

/** Category overwrites with the channel's per-role entries merged on top. Keys lower-cased. */
export function effectiveOverwrites(cat: CategorySpec | null, spec?: ChannelSpec): Record<string, OverwriteSpec> {
  const out: Record<string, OverwriteSpec> = {};
  const merge = (o?: Overwrites) => {
    for (const [k, v] of Object.entries(o ?? {})) {
      if (v === null) delete out[k.toLowerCase()];
      else out[k.toLowerCase()] = v;
    }
  };
  merge(cat?.overwrites);
  if (spec) merge(spec.overwrites);
  return out;
}

// ---------- matching ----------

export interface Claims {
  roles: Map<RoleSpec, RoleSnap>;
  categories: Map<CategorySpec, ChannelSnap>;
  channels: Map<ChannelSpec, ChannelSnap>;
}

/** Pair layout entries with existing roles/channels by name, so edits keep ids, history and pins. */
export function matchLayout(layout: Layout, snap: GuildSnap): Claims {
  const claimed = new Set<string>();
  const roles = new Map<RoleSpec, RoleSnap>();
  const roleCands = snap.roles.filter((r) => !r.managed && !r.isEveryone).sort((a, b) => b.position - a.position);
  for (const spec of layout.roles) {
    const hit = roleCands.find((r) => !claimed.has(r.id) && r.name.toLowerCase() === spec.name.toLowerCase());
    if (hit) { roles.set(spec, hit); claimed.add(hit.id); }
  }

  const sorted = [...snap.channels].sort(bySnapPosition);
  const categories = new Map<CategorySpec, ChannelSnap>();
  for (const cat of layout.categories) {
    const hit = sorted.find((c) => c.kind === 'category' && !claimed.has(c.id) && normName(c.name) === normName(cat.name));
    if (hit) { categories.set(cat, hit); claimed.add(hit.id); }
  }

  const channels = new Map<ChannelSpec, ChannelSnap>();
  const specs = allChannelSpecs(layout);
  // pass 1: same parent; pass 2: anywhere (the channel gets moved)
  for (const sameParentOnly of [true, false]) {
    for (const { spec, cat } of specs) {
      if (channels.has(spec)) continue;
      const parentId = cat ? categories.get(cat)?.id : null;
      const hit = sorted.find((c) =>
        c.kind !== 'category' && !claimed.has(c.id) &&
        kindCompatible(kindOf(spec), c.kind) &&
        normName(c.name) === normName(spec.name) &&
        (!sameParentOnly || (parentId !== undefined && c.parentId === parentId)));
      if (hit) { channels.set(spec, hit); claimed.add(hit.id); }
    }
  }
  return { roles, categories, channels };
}

// ---------- overwrites ----------

export interface ResolvedOverwrite { id: string; allow: bigint; deny: bigint }

export function roleNameIndex(snap: GuildSnap, claims: Claims): Map<string, string> {
  const idx = new Map<string, string>();
  for (const r of [...snap.roles].sort((a, b) => b.position - a.position)) {
    if (!r.isEveryone && !idx.has(r.name.toLowerCase())) idx.set(r.name.toLowerCase(), r.id);
  }
  for (const [spec, r] of claims.roles) idx.set(spec.name.toLowerCase(), r.id);
  idx.set('@everyone', snap.everyoneId);
  return idx;
}

export function resolveOverwrites(
  ow: Record<string, OverwriteSpec>, nameToId: Map<string, string>,
): { resolved: ResolvedOverwrite[]; missing: string[] } {
  const resolved: ResolvedOverwrite[] = [];
  const missing: string[] = [];
  for (const [key, spec] of Object.entries(ow)) {
    const id = nameToId.get(key);
    if (!id) { missing.push(key); continue; }
    resolved.push({ id, allow: toBits(spec.allow), deny: toBits(spec.deny) });
  }
  return { resolved, missing };
}

/** Role overwrites the layout governs (member overwrites and bot-role overwrites are left alone). */
export function governedOverwrites(ch: ChannelSnap, snap: GuildSnap): ResolvedOverwrite[] {
  const managed = new Set(snap.roles.filter((r) => r.managed).map((r) => r.id));
  return ch.overwrites.filter((o) => o.kind === 'role' && !managed.has(o.id));
}

const owKey = (list: ResolvedOverwrite[]) =>
  list.filter((o) => o.allow !== 0n || o.deny !== 0n)
    .map((o) => `${o.id}:${o.allow}:${o.deny}`).sort().join('|');

// ---------- plan ----------

export type Op =
  | { kind: 'everyone.update'; permissions: bigint; diffs: string[] }
  | { kind: 'role.create'; spec: RoleSpec }
  | { kind: 'role.update'; id: string; spec: RoleSpec; diffs: string[] }
  | { kind: 'role.delete'; id: string; name: string }
  | { kind: 'roles.reorder' }
  | { kind: 'category.create'; spec: CategorySpec }
  | { kind: 'category.update'; id: string; spec: CategorySpec; diffs: string[] }
  | { kind: 'channel.create'; spec: ChannelSpec; cat: CategorySpec | null }
  | { kind: 'channel.update'; id: string; spec: ChannelSpec; cat: CategorySpec | null; diffs: string[] }
  | { kind: 'channel.delete'; id: string; name: string; isCategory: boolean }
  | { kind: 'channels.reorder' };

export interface Plan { ops: Op[]; warnings: string[] }

function diffPerms(want: bigint, have: bigint): string {
  const add = bitsToNames(want & ~have);
  const rem = bitsToNames(have & ~want);
  return [add.length ? `+${add.join(',+')}` : '', rem.length ? `-${rem.join(',-')}` : ''].filter(Boolean).join(' ');
}

export function planLayout(layout: Layout, snap: GuildSnap, opts: { prune?: boolean } = {}): Plan {
  const ops: Op[] = [];
  const warnings: string[] = [];
  const claims = matchLayout(layout, snap);
  const nameToId = roleNameIndex(snap, claims);
  const layoutRoleNames = new Set(layout.roles.map((r) => r.name.toLowerCase()));

  validate(layout, warnings);

  // @everyone
  if (layout.everyone) {
    const want = toBits(layout.everyone.permissions);
    if (want !== snap.everyonePermissions) {
      ops.push({ kind: 'everyone.update', permissions: want, diffs: [diffPerms(want, snap.everyonePermissions)] });
    }
  }

  // roles
  let rolesChanged = false;
  for (const spec of layout.roles) {
    const have = claims.roles.get(spec);
    if (!have) { ops.push({ kind: 'role.create', spec }); rolesChanged = true; continue; }
    const diffs: string[] = [];
    if (have.name !== spec.name) diffs.push(`name "${have.name}" -> "${spec.name}"`);
    if (spec.color !== undefined && have.color !== parseColor(spec.color)) diffs.push(`color ${formatColor(have.color)} -> ${spec.color}`);
    if (spec.hoist !== undefined && have.hoist !== spec.hoist) diffs.push(`hoist -> ${spec.hoist}`);
    if (spec.mentionable !== undefined && have.mentionable !== spec.mentionable) diffs.push(`mentionable -> ${spec.mentionable}`);
    if (spec.permissions !== undefined) {
      const want = toBits(spec.permissions);
      if (want !== have.permissions) diffs.push(`perms ${diffPerms(want, have.permissions)}`);
    }
    if (!diffs.length) continue;
    if (have.position >= snap.botTopPosition) {
      warnings.push(`Role "${have.name}" is at/above the bot's role; can't edit it (${diffs.join('; ')}). Move the bot role higher.`);
      continue;
    }
    ops.push({ kind: 'role.update', id: have.id, spec, diffs });
  }
  const claimedOrder = [...claims.roles.values()].sort((a, b) => b.position - a.position).map((r) => r.id);
  const desiredOrder = layout.roles.map((s) => claims.roles.get(s)?.id).filter((x): x is string => !!x);
  if (rolesChanged || claimedOrder.join() !== desiredOrder.join()) ops.push({ kind: 'roles.reorder' });

  // overwrite diff helper
  const owDiff = (ch: ChannelSnap, want: Record<string, OverwriteSpec>): string | null => {
    const { resolved, missing } = resolveOverwrites(want, nameToId);
    const unknown = missing.filter((m) => !layoutRoleNames.has(m));
    for (const u of unknown) warnings.push(`Overwrite on "${ch.name}" references unknown role "${u}" (skipped).`);
    const pendingRole = missing.some((m) => layoutRoleNames.has(m));
    return pendingRole || owKey(resolved) !== owKey(governedOverwrites(ch, snap)) ? 'permission overwrites' : null;
  };

  // categories
  let channelsMoved = false;
  for (const cat of layout.categories) {
    const have = claims.categories.get(cat);
    if (!have) { ops.push({ kind: 'category.create', spec: cat }); channelsMoved = true; continue; }
    const diffs: string[] = [];
    if (have.name !== cat.name) diffs.push(`name "${have.name}" -> "${cat.name}"`);
    const ow = owDiff(have, effectiveOverwrites(cat));
    if (ow) diffs.push(ow);
    if (diffs.length) ops.push({ kind: 'category.update', id: have.id, spec: cat, diffs });
  }

  // channels
  for (const { spec, cat } of allChannelSpecs(layout)) {
    const have = claims.channels.get(spec);
    if (!have) { ops.push({ kind: 'channel.create', spec, cat }); channelsMoved = true; continue; }
    const kind = kindOf(spec);
    const diffs: string[] = [];
    if (have.name !== desiredName(spec)) diffs.push(`name "${have.name}" -> "${desiredName(spec)}"`);
    if (have.kind !== kind) diffs.push(`type ${have.kind} -> ${kind}`);
    const parentId = cat ? claims.categories.get(cat)?.id ?? 'new' : null;
    if (have.parentId !== parentId) { diffs.push(`move to ${cat ? `"${cat.name}"` : 'top level'}`); channelsMoved = true; }
    if (spec.topic !== undefined && isTextLike(kind) && (have.topic ?? '') !== spec.topic) diffs.push('topic');
    if (spec.nsfw !== undefined && have.nsfw !== spec.nsfw) diffs.push(`nsfw -> ${spec.nsfw}`);
    if (spec.slowmode !== undefined && kind !== 'stage' && kind !== 'announcement' && have.slowmode !== spec.slowmode) diffs.push(`slowmode ${have.slowmode}s -> ${spec.slowmode}s`);
    if (spec.userLimit !== undefined && !isTextLike(kind) && have.userLimit !== spec.userLimit) diffs.push(`userLimit -> ${spec.userLimit}`);
    const ow = owDiff(have, effectiveOverwrites(cat, spec));
    if (ow) diffs.push(ow);
    if (diffs.length) ops.push({ kind: 'channel.update', id: have.id, spec, cat, diffs });
  }

  // order
  if (channelsMoved || !channelOrderMatches(layout, snap, claims)) ops.push({ kind: 'channels.reorder' });

  // prune
  if (opts.prune) {
    const keepRoles = new Set([...claims.roles.values()].map((r) => r.id));
    for (const r of snap.roles) {
      if (r.isEveryone || r.managed || keepRoles.has(r.id) || r.position >= snap.botTopPosition) continue;
      ops.push({ kind: 'role.delete', id: r.id, name: r.name });
    }
    const keepCh = new Set([...claims.channels.values(), ...claims.categories.values()].map((c) => c.id));
    const doomed = snap.channels.filter((c) => !keepCh.has(c.id) && c.kind !== 'other');
    // children before categories
    for (const c of doomed.sort((a, b) => Number(a.kind === 'category') - Number(b.kind === 'category'))) {
      ops.push({ kind: 'channel.delete', id: c.id, name: c.name, isCategory: c.kind === 'category' });
    }
  }

  return { ops, warnings };
}

function channelOrderMatches(layout: Layout, snap: GuildSnap, claims: Claims): boolean {
  const sameOrder = (wantIds: string[], haveIds: string[]) => {
    const want = wantIds.filter((id) => haveIds.includes(id));
    const have = haveIds.filter((id) => wantIds.includes(id));
    return want.join() === have.join();
  };
  const sorted = [...snap.channels].sort(bySnapPosition);
  const wantCats = layout.categories.map((c) => claims.categories.get(c)?.id).filter((x): x is string => !!x);
  if (!sameOrder(wantCats, sorted.filter((c) => c.kind === 'category').map((c) => c.id))) return false;

  const groups: { parentId: string | null; specs: ChannelSpec[] }[] = [
    { parentId: null, specs: layout.channels ?? [] },
    ...layout.categories.map((c) => ({ parentId: claims.categories.get(c)?.id ?? '?', specs: c.channels })),
  ];
  for (const g of groups) {
    for (const grp of [0, 1]) {
      const want = g.specs.filter((s) => displayGroup(kindOf(s)) === grp)
        .map((s) => claims.channels.get(s)?.id).filter((x): x is string => !!x);
      const have = sorted.filter((c) => c.kind !== 'category' && c.parentId === g.parentId && displayGroup(c.kind) === grp).map((c) => c.id);
      if (!sameOrder(want, have)) return false;
    }
  }
  return true;
}

function validate(layout: Layout, warnings: string[]): void {
  const seen = new Set<string>();
  for (const r of layout.roles) {
    const k = r.name.toLowerCase();
    if (seen.has(k)) warnings.push(`Duplicate role "${r.name}" in layout.`);
    seen.add(k);
    if (r.color && !/^#?[0-9a-f]{6}$/i.test(r.color)) warnings.push(`Role "${r.name}" color "${r.color}" is not #rrggbb.`);
  }
  for (const { spec } of allChannelSpecs(layout)) {
    if (spec.name.length < 1 || spec.name.length > 100) warnings.push(`Channel name "${spec.name}" must be 1-100 chars.`);
  }
}

// ---------- ordering (computed on a fresh snapshot after creates) ----------

/** Layout roles as one block right under the bot's role, in layout order; others keep relative order below. */
export function computeRoleOrder(layout: Layout, snap: GuildSnap): { role: string; position: number }[] {
  const claims = matchLayout(layout, snap);
  const below = snap.roles.filter((r) => !r.isEveryone && r.position < snap.botTopPosition)
    .sort((a, b) => b.position - a.position);
  const block = layout.roles.map((s) => claims.roles.get(s)).filter((r): r is RoleSnap => !!r && r.position < snap.botTopPosition);
  const blockIds = new Set(block.map((r) => r.id));
  const final = [...block, ...below.filter((r) => !blockIds.has(r.id))];
  return final.map((r, i) => ({ role: r.id, position: final.length - i }));
}

/** Categories, then channels inside each category, in layout order; unmanaged ones after. */
export function computeChannelOrder(layout: Layout, snap: GuildSnap): { channel: string; position: number }[] {
  const claims = matchLayout(layout, snap);
  const sorted = [...snap.channels].sort(bySnapPosition);
  const out: { channel: string; position: number }[] = [];
  const emit = (ids: string[]) => ids.forEach((id, i) => out.push({ channel: id, position: i }));
  const ordered = (specIds: (string | undefined)[], rest: ChannelSnap[]) => {
    const ids = specIds.filter((x): x is string => !!x);
    return [...ids, ...rest.map((c) => c.id).filter((id) => !ids.includes(id))];
  };

  emit(ordered(layout.categories.map((c) => claims.categories.get(c)?.id), sorted.filter((c) => c.kind === 'category')));
  emit(ordered((layout.channels ?? []).map((s) => claims.channels.get(s)?.id),
    sorted.filter((c) => c.kind !== 'category' && c.parentId === null)));
  for (const cat of layout.categories) {
    const catId = claims.categories.get(cat)?.id;
    if (!catId) continue;
    emit(ordered(cat.channels.map((s) => claims.channels.get(s)?.id),
      sorted.filter((c) => c.kind !== 'category' && c.parentId === catId)));
  }
  return out;
}

// ---------- pretty print ----------

export function describeOp(op: Op): string {
  switch (op.kind) {
    case 'everyone.update': return `~ @everyone perms ${op.diffs.join('; ')}`;
    case 'role.create': return `+ role "${op.spec.name}"`;
    case 'role.update': return `~ role "${op.spec.name}": ${op.diffs.join('; ')}`;
    case 'role.delete': return `- role "${op.name}"`;
    case 'roles.reorder': return '~ reorder roles';
    case 'category.create': return `+ category "${op.spec.name}"`;
    case 'category.update': return `~ category "${op.spec.name}": ${op.diffs.join('; ')}`;
    case 'channel.create': return `+ ${kindOf(op.spec)} #${desiredName(op.spec)}${op.cat ? ` in "${op.cat.name}"` : ''}`;
    case 'channel.update': return `~ #${desiredName(op.spec)}: ${op.diffs.join('; ')}`;
    case 'channel.delete': return `- ${op.isCategory ? 'category' : 'channel'} "${op.name}"`;
    case 'channels.reorder': return '~ reorder channels';
  }
}

export function formatPlan(plan: Plan): string {
  const lines = plan.ops.length ? plan.ops.map(describeOp) : ['No changes. Server matches the layout.'];
  if (plan.warnings.length) lines.push('', 'Warnings:', ...plan.warnings.map((w) => `! ${w}`));
  return lines.join('\n');
}
