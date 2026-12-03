import { describe, expect, it } from 'vitest';
import { PermissionFlagsBits as P } from 'discord.js';
import realLayout from '../config/layout';
import { messages } from '../config/messages';
import { botConfig } from '../config/bot';
import { exportLayout } from '../src/layout/export';
import {
  bitsToNames, computeChannelOrder, computeRoleOrder, effectiveOverwrites, matchLayout, normName, planLayout, toBits,
} from '../src/layout/plan';
import { defineLayout, type GuildSnap } from '../src/layout/types';
import { channel, role, sampleGuild } from './fixtures';

const layout = defineLayout({
  everyone: { permissions: ['ReadMessageHistory'] },
  roles: [
    { name: 'Steward', color: '#8e2c2c', permissions: ['KickMembers'] },
    { name: 'Vassal', permissions: ['ViewChannel', 'SendMessages'] },
  ],
  categories: [
    {
      name: 'Text Channels',
      overwrites: { '@everyone': { deny: ['ViewChannel'] }, Vassal: { allow: ['ViewChannel'] } },
      channels: [
        { name: 'General', topic: 'hi' },
        { name: 'staff', overwrites: { Vassal: null, Steward: { allow: ['ViewChannel'] } } },
        { name: 'General', type: 'voice' },
      ],
    },
  ],
});

const kinds = (snap: GuildSnap, prune = false) => planLayout(layout, snap, { prune }).ops.map((o) => o.kind);

describe('helpers', () => {
  it('round-trips permission bits', () => {
    const bits = P.ViewChannel | P.SendMessages | P.KickMembers;
    expect(toBits(bitsToNames(bits))).toBe(bits);
  });
  it('normalises names like Discord text channels', () => {
    expect(normName('  Great   Hall ')).toBe('great-hall');
  });
  it('merges channel overwrites per role, null drops inherited', () => {
    const cat = layout.categories[0]!;
    const eff = effectiveOverwrites(cat, cat.channels[1]);
    expect(Object.keys(eff).sort()).toEqual(['@everyone', 'steward']);
  });
});

describe('matchLayout', () => {
  it('matches text by normalised name and voice separately', () => {
    const snap = sampleGuild();
    const c = matchLayout(layout, snap);
    const [general, staff, voice] = layout.categories[0]!.channels;
    expect(c.channels.get(general!)?.kind).toBe('text');
    expect(c.channels.get(voice!)?.kind).toBe('voice');
    expect(c.channels.has(staff!)).toBe(false);
    expect(c.roles.size).toBe(1); // only Vassal exists
  });
});

describe('planLayout', () => {
  it('creates missing, updates drifted, never deletes without prune', () => {
    const ops = kinds(sampleGuild());
    expect(ops).toContain('everyone.update');
    expect(ops).toContain('role.create'); // Steward
    expect(ops).toContain('role.update'); // Vassal perms
    expect(ops).toContain('channel.create'); // staff
    expect(ops).toContain('channel.update'); // general topic + overwrites
    expect(ops).toContain('category.update'); // overwrites
    expect(ops.some((k) => k.endsWith('.delete'))).toBe(false);
  });

  it('prune deletes unmanaged roles below the bot, never managed or above-bot roles', () => {
    const snap = sampleGuild();
    const plan = planLayout(layout, snap, { prune: true });
    const deleted = plan.ops.flatMap((o) => (o.kind === 'role.delete' ? [o.name] : []));
    expect(deleted.sort()).toEqual(['moderator', 'old-role']);
  });

  it('warns instead of editing roles above the bot', () => {
    const snap = sampleGuild();
    snap.roles.find((r) => r.name === 'Vassal')!.position = 9;
    const plan = planLayout(layout, snap);
    expect(plan.ops.some((o) => o.kind === 'role.update')).toBe(false);
    expect(plan.warnings.join()).toMatch(/above the bot/);
  });

  it('flags unknown overwrite roles', () => {
    const l = defineLayout({ roles: [], categories: [{ name: 'X', overwrites: { Ghost: { allow: ['ViewChannel'] } }, channels: [] }] });
    const snap = sampleGuild();
    snap.channels.push(channel('X', 'category', 1));
    expect(planLayout(l, snap).warnings.join()).toMatch(/ghost/i);
  });

  it('export -> plan is a no-op (the export captures the server exactly)', () => {
    const snap = sampleGuild();
    const [cat, general] = snap.channels;
    const mod = snap.roles.find((r) => r.name === 'moderator')!;
    cat!.overwrites = [{ id: snap.everyoneId, kind: 'role', allow: 0n, deny: P.ViewChannel }];
    general!.overwrites = [{ id: mod.id, kind: 'role', allow: P.ViewChannel, deny: 0n }, { id: '42', kind: 'member', allow: P.SendMessages, deny: 0n }];
    general!.topic = 'talk';
    const plan = planLayout(exportLayout(snap), snap, { prune: true });
    expect(plan.ops).toEqual([]);
    expect(plan.warnings).toEqual([]);
  });
});

describe('ordering', () => {
  it('puts layout roles as a block under the bot, in layout order', () => {
    const snap = sampleGuild();
    snap.roles.push(role('Steward', 1));
    const order = computeRoleOrder(layout, snap);
    const byId = new Map(snap.roles.map((r) => [r.id, r.name]));
    const names = [...order].sort((a, b) => b.position - a.position).map((o) => byId.get(o.role));
    expect(names).toEqual(['Steward', 'Vassal', 'moderator', 'old-role']);
    expect(Math.max(...order.map((o) => o.position))).toBeLessThan(snap.botTopPosition);
  });

  it('orders channels inside a category per layout', () => {
    const snap = sampleGuild();
    const cat = snap.channels[0]!;
    snap.channels.push(channel('staff', 'text', 5, { parentId: cat.id }));
    snap.channels[1]!.position = 7; // general after staff
    const order = computeChannelOrder(layout, snap);
    const pos = (name: string, kind = 'text') => order.find((o) => o.channel === snap.channels.find((c) => c.name === name && c.kind === kind)!.id)!.position;
    expect(pos('general')).toBeLessThan(pos('staff'));
  });

  it('detects out-of-order channels but not voice-below-text', () => {
    const snap = sampleGuild();
    const l = defineLayout({ roles: [], categories: [{ name: 'Text Channels', channels: [{ name: 'General', type: 'voice' }, { name: 'general' }] }] });
    expect(planLayout(l, snap).ops.map((o) => o.kind)).not.toContain('channels.reorder');
  });
});

describe('shipped config', () => {
  const all = [...(realLayout.channels ?? []), ...realLayout.categories.flatMap((c) => c.channels)];
  it('every managed message key exists', () => {
    for (const ch of all) for (const k of ch.messages ?? []) expect(messages[k], k).toBeDefined();
  });
  it('every role referenced by config exists in the layout', () => {
    const names = new Set(realLayout.roles.map((r) => r.name));
    for (const r of [botConfig.roles.member, ...botConfig.roles.staff, ...botConfig.selfRoles.map((s) => s.role)]) expect(names.has(r), r).toBe(true);
  });
  it('every channel referenced by config exists in the layout', () => {
    const names = new Set(all.map((c) => normName(c.name)));
    for (const c of Object.values(botConfig.channels)) expect(names.has(c), c).toBe(true);
  });
  it('plans cleanly against an empty server with no warnings', () => {
    const empty: GuildSnap = { everyoneId: '1', everyonePermissions: 0n, botTopPosition: 1, roles: [role('@everyone', 0, { isEveryone: true })], channels: [] };
    empty.roles[0]!.id = '1';
    const plan = planLayout(realLayout, empty);
    expect(plan.warnings).toEqual([]);
    expect(plan.ops.filter((o) => o.kind === 'role.create')).toHaveLength(realLayout.roles.length);
  });
});
