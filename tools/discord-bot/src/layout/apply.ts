import {
  ChannelType, OverwriteType, type Guild, type GuildChannelCreateOptions, type GuildChannelEditOptions,
  type OverwriteResolvable,
} from 'discord.js';
import { messages } from '../../config/messages';
import { renderMessage } from '../panels';
import { store } from '../store';
import {
  allChannelSpecs, computeChannelOrder, computeRoleOrder, describeOp, desiredName, effectiveOverwrites,
  governedOverwrites, kindOf, matchLayout, parseColor, planLayout, resolveOverwrites, roleNameIndex, toBits,
  type Op, type Plan,
} from './plan';
import { snapshotGuild } from './snapshot';
import type { CategorySpec, ChannelKind, ChannelSnap, ChannelSpec, GuildSnap, Layout } from './types';

const TYPE: Record<ChannelKind, ChannelType.GuildText | ChannelType.GuildVoice | ChannelType.GuildAnnouncement | ChannelType.GuildForum | ChannelType.GuildStageVoice> = {
  text: ChannelType.GuildText,
  voice: ChannelType.GuildVoice,
  announcement: ChannelType.GuildAnnouncement,
  forum: ChannelType.GuildForum,
  stage: ChannelType.GuildStageVoice,
};

export interface ApplyResult { done: string[]; failed: string[]; warnings: string[] }
type Log = (line: string) => void;

export async function planFor(guild: Guild, layout: Layout, prune = false): Promise<Plan> {
  return planLayout(layout, await snapshotGuild(guild), { prune });
}

export async function applyLayout(guild: Guild, layout: Layout, opts: { prune?: boolean; log?: Log } = {}): Promise<ApplyResult> {
  const log = opts.log ?? (() => {});
  let snap = await snapshotGuild(guild);
  const plan = planLayout(layout, snap, { prune: opts.prune });
  const res: ApplyResult = { done: [], failed: [], warnings: [...plan.warnings] };

  const claims = matchLayout(layout, snap);
  const nameToId = roleNameIndex(snap, claims);
  const catIds = new Map<CategorySpec, string>([...claims.categories].map(([s, c]) => [s, c.id]));

  const overwritesFor = (cat: CategorySpec | null, spec: ChannelSpec | undefined, existing?: ChannelSnap): OverwriteResolvable[] => {
    const { resolved, missing } = resolveOverwrites(effectiveOverwrites(cat, spec), nameToId);
    for (const m of missing) res.warnings.push(`Overwrite role "${m}" not found on ${spec ? `#${spec.name}` : `"${cat?.name}"`}.`);
    const governed = new Set(existing ? governedOverwrites(existing, snap).map((o) => o.id) : []);
    const keep = (existing?.overwrites ?? []).filter((o) => !governed.has(o.id)); // member + bot-role overwrites
    return [
      ...resolved.map((o) => ({ id: o.id, allow: o.allow, deny: o.deny, type: OverwriteType.Role })),
      ...keep.map((o) => ({ id: o.id, allow: o.allow, deny: o.deny, type: o.kind === 'role' ? OverwriteType.Role : OverwriteType.Member })),
    ];
  };

  const channelFields = (spec: ChannelSpec): GuildChannelEditOptions => {
    const k = kindOf(spec);
    const f: GuildChannelEditOptions = { name: desiredName(spec) };
    if (spec.topic !== undefined && (k === 'text' || k === 'announcement' || k === 'forum')) f.topic = spec.topic;
    if (spec.nsfw !== undefined && k !== 'stage') f.nsfw = spec.nsfw;
    if (spec.slowmode !== undefined && (k === 'text' || k === 'forum' || k === 'voice')) f.rateLimitPerUser = spec.slowmode;
    if (spec.userLimit !== undefined && (k === 'voice' || k === 'stage')) f.userLimit = spec.userLimit;
    return f;
  };

  const byId = new Map(snap.channels.map((c) => [c.id, c]));
  const reason = 'The Marches layout apply';

  const run = async (op: Op): Promise<void> => {
    switch (op.kind) {
      case 'everyone.update':
        await guild.roles.everyone.setPermissions(op.permissions, reason);
        return;
      case 'role.create': {
        const r = await guild.roles.create({
          name: op.spec.name,
          colors: { primaryColor: parseColor(op.spec.color) },
          hoist: op.spec.hoist ?? false,
          mentionable: op.spec.mentionable ?? false,
          permissions: toBits(op.spec.permissions),
          reason,
        });
        nameToId.set(op.spec.name.toLowerCase(), r.id);
        return;
      }
      case 'role.update':
        await guild.roles.edit(op.id, {
          name: op.spec.name,
          ...(op.spec.color !== undefined && { colors: { primaryColor: parseColor(op.spec.color) } }),
          ...(op.spec.hoist !== undefined && { hoist: op.spec.hoist }),
          ...(op.spec.mentionable !== undefined && { mentionable: op.spec.mentionable }),
          ...(op.spec.permissions !== undefined && { permissions: toBits(op.spec.permissions) }),
          reason,
        });
        return;
      case 'role.delete':
        await guild.roles.delete(op.id, reason);
        return;
      case 'category.create': {
        const c = await guild.channels.create({
          name: op.spec.name, type: ChannelType.GuildCategory, permissionOverwrites: overwritesFor(op.spec, undefined), reason,
        });
        catIds.set(op.spec, c.id);
        return;
      }
      case 'category.update':
        await guild.channels.edit(op.id, {
          name: op.spec.name, permissionOverwrites: overwritesFor(op.spec, undefined, byId.get(op.id)), reason,
        });
        return;
      case 'channel.create': {
        const k = kindOf(op.spec);
        const base = {
          ...channelFields(op.spec),
          name: desiredName(op.spec),
          parent: op.cat ? catIds.get(op.cat) ?? null : null,
          permissionOverwrites: overwritesFor(op.cat, op.spec),
          reason,
        };
        try {
          await guild.channels.create({ ...base, type: TYPE[k] } as GuildChannelCreateOptions & { name: string });
        } catch (e) {
          // Announcement and forum channels need Community enabled; fall back to text.
          if (k !== 'announcement' && k !== 'forum') throw e;
          await guild.channels.create({ ...base, type: ChannelType.GuildText } as GuildChannelCreateOptions & { name: string });
          res.warnings.push(`#${base.name} created as text: ${k} needs Community enabled (${(e as Error).message}).`);
        }
        return;
      }
      case 'channel.update': {
        const k = kindOf(op.spec);
        const have = byId.get(op.id);
        const edit: GuildChannelEditOptions = {
          ...channelFields(op.spec),
          parent: op.cat ? catIds.get(op.cat) ?? null : null,
          lockPermissions: false,
          permissionOverwrites: overwritesFor(op.cat, op.spec, have),
          reason,
        };
        if (have && have.kind !== k && (k === 'text' || k === 'announcement')) edit.type = TYPE[k] as ChannelType.GuildText | ChannelType.GuildAnnouncement;
        await guild.channels.edit(op.id, edit);
        return;
      }
      case 'channel.delete':
        await guild.channels.delete(op.id, reason);
        return;
      case 'roles.reorder': {
        snap = await snapshotGuild(guild);
        await guild.roles.setPositions(computeRoleOrder(layout, snap));
        return;
      }
      case 'channels.reorder': {
        snap = await snapshotGuild(guild);
        await guild.channels.setPositions(computeChannelOrder(layout, snap));
        return;
      }
    }
  };

  // Reorders run after every create/update/delete so they see the final set.
  const ordered = [...plan.ops.filter((o) => !o.kind.endsWith('.reorder')), ...plan.ops.filter((o) => o.kind.endsWith('.reorder'))];
  for (const op of ordered) {
    const line = describeOp(op);
    try {
      await run(op);
      res.done.push(line);
      log(`ok   ${line}`);
    } catch (e) {
      res.failed.push(`${line} — ${(e as Error).message}`);
      log(`FAIL ${line} — ${(e as Error).message}`);
    }
  }

  const sync = await syncMessages(guild, layout, log);
  res.done.push(...sync.done);
  res.failed.push(...sync.failed);
  return res;
}

/** Post or edit every managed message declared on layout channels. */
export async function syncMessages(guild: Guild, layout: Layout, log: Log = () => {}): Promise<{ done: string[]; failed: string[] }> {
  const out = { done: [] as string[], failed: [] as string[] };
  const snap: GuildSnap = await snapshotGuild(guild);
  const claims = matchLayout(layout, snap);
  for (const { spec } of allChannelSpecs(layout)) {
    for (const key of spec.messages ?? []) {
      const label = `message "${key}" in #${desiredName(spec)}`;
      try {
        const msgSpec = messages[key];
        if (!msgSpec) throw new Error(`no message "${key}" in config/messages.ts`);
        const chSnap = claims.channels.get(spec);
        const ch = chSnap && guild.channels.cache.get(chSnap.id);
        if (!ch?.isTextBased() || ch.isThread()) throw new Error('channel missing or not text');
        const payload = renderMessage(guild, msgSpec);
        const prev = store.managedMessage(key);
        const existing = prev?.channelId === ch.id ? await ch.messages.fetch(prev.messageId).catch(() => null) : null;
        if (existing) {
          await existing.edit({ content: payload.content ?? null, embeds: payload.embeds, components: payload.components, allowedMentions: payload.allowedMentions });
        } else {
          const sent = await ch.send(payload);
          store.setManagedMessage(key, ch.id, sent.id);
        }
        out.done.push(`${existing ? '~' : '+'} ${label}`);
        log(`ok   ${existing ? '~' : '+'} ${label}`);
      } catch (e) {
        out.failed.push(`${label} — ${(e as Error).message}`);
        log(`FAIL ${label} — ${(e as Error).message}`);
      }
    }
  }
  return out;
}

/** Give the member role to every human who lacks it (use when switching an existing server to this layout). */
export async function grantMemberRole(guild: Guild, roleName: string, log: Log = () => {}): Promise<number> {
  const role = guild.roles.cache.find((r) => r.name.toLowerCase() === roleName.toLowerCase());
  if (!role) throw new Error(`Role "${roleName}" not found. Apply the layout first.`);
  const members = await guild.members.fetch();
  let n = 0;
  for (const m of members.values()) {
    if (m.user.bot || m.roles.cache.has(role.id)) continue;
    try { await m.roles.add(role, 'Grant member role to existing members'); n++; }
    catch (e) { log(`FAIL ${m.user.tag}: ${(e as Error).message}`); }
  }
  return n;
}
