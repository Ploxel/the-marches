import { bitsToNames, bySnapPosition, formatColor, governedOverwrites } from './plan';
import type { CategorySpec, ChannelSnap, ChannelSpec, GuildSnap, Layout, OverwriteSpec, Overwrites } from './types';

/** Turn the live server into a layout, so the current state can be edited and re-applied. */
export function exportLayout(snap: GuildSnap): Layout {
  const roleName = new Map(snap.roles.map((r) => [r.id, r.isEveryone ? '@everyone' : r.name]));
  const ow = (ch: ChannelSnap): Record<string, OverwriteSpec> => {
    const out: Record<string, OverwriteSpec> = {};
    for (const o of governedOverwrites(ch, snap)) {
      const name = roleName.get(o.id);
      if (!name || (o.allow === 0n && o.deny === 0n)) continue;
      const spec: OverwriteSpec = {};
      if (o.allow) spec.allow = bitsToNames(o.allow);
      if (o.deny) spec.deny = bitsToNames(o.deny);
      out[name] = spec;
    }
    return out;
  };
  const same = (a?: OverwriteSpec | null, b?: OverwriteSpec | null) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
  /** Channel entries as a delta on top of the category's (null = drop inherited). */
  const delta = (cat: Record<string, OverwriteSpec>, ch: Record<string, OverwriteSpec>): Overwrites | undefined => {
    const d: Overwrites = {};
    for (const k of Object.keys(cat)) if (!(k in ch)) d[k] = null;
    for (const [k, v] of Object.entries(ch)) if (!same(cat[k], v)) d[k] = v;
    return Object.keys(d).length ? d : undefined;
  };
  const channel = (c: ChannelSnap, catOw: Record<string, OverwriteSpec>): ChannelSpec => {
    const kind = c.kind as Exclude<ChannelSnap['kind'], 'category' | 'other'>;
    const spec: ChannelSpec = { name: c.name };
    if (kind !== 'text') spec.type = kind;
    if (c.topic) spec.topic = c.topic;
    if (c.nsfw) spec.nsfw = true;
    if (c.slowmode) spec.slowmode = c.slowmode;
    if (c.userLimit) spec.userLimit = c.userLimit;
    const d = delta(catOw, ow(c));
    if (d) spec.overwrites = d;
    return spec;
  };
  const sorted = [...snap.channels].filter((c) => c.kind !== 'other').sort(bySnapPosition);
  const byGroup = (a: ChannelSnap, b: ChannelSnap) =>
    Number(a.kind === 'voice' || a.kind === 'stage') - Number(b.kind === 'voice' || b.kind === 'stage');

  const categories: CategorySpec[] = sorted.filter((c) => c.kind === 'category').map((cat) => {
    const catOw = ow(cat);
    const spec: CategorySpec = {
      name: cat.name,
      channels: sorted.filter((c) => c.parentId === cat.id && c.kind !== 'category').sort(byGroup).map((c) => channel(c, catOw)),
    };
    if (Object.keys(catOw).length) spec.overwrites = catOw;
    return spec;
  });

  return {
    everyone: { permissions: bitsToNames(snap.everyonePermissions) },
    roles: snap.roles.filter((r) => !r.isEveryone && !r.managed).sort((a, b) => b.position - a.position).map((r) => ({
      name: r.name,
      color: formatColor(r.color),
      hoist: r.hoist,
      mentionable: r.mentionable,
      permissions: bitsToNames(r.permissions),
    })),
    channels: sorted.filter((c) => c.kind !== 'category' && c.parentId === null).sort(byGroup).map((c) => channel(c, {})),
    categories,
  };
}

export const layoutToSource = (layout: Layout): string =>
  `// Exported from the live server. Edit, then rename to layout.ts to make it the source of truth.\n` +
  `import { defineLayout } from '../src/layout/types';\n\nexport default defineLayout(${JSON.stringify(layout, null, 2)});\n`;
