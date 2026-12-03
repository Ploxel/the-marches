import type { PermissionFlagsBits } from 'discord.js';

/** Any key of discord.js PermissionFlagsBits, e.g. 'ViewChannel', 'SendMessages'. */
export type PermName = keyof typeof PermissionFlagsBits;
export type ChannelKind = 'text' | 'voice' | 'announcement' | 'forum' | 'stage';

export interface OverwriteSpec {
  allow?: PermName[];
  deny?: PermName[];
}
/**
 * Keyed by role name (case-insensitive) or '@everyone'.
 * On a channel, entries are merged per role onto the category's overwrites;
 * `null` drops an inherited entry.
 */
export type Overwrites = Record<string, OverwriteSpec | null>;

export interface RoleSpec {
  name: string;
  /** '#rrggbb' */
  color?: string;
  hoist?: boolean;
  mentionable?: boolean;
  permissions?: PermName[];
}

export interface ChannelSpec {
  name: string;
  /** default 'text' */
  type?: ChannelKind;
  /** undefined = leave as is */
  topic?: string;
  nsfw?: boolean;
  /** seconds, text/forum/voice */
  slowmode?: number;
  /** voice/stage, 0 = unlimited */
  userLimit?: number;
  overwrites?: Overwrites;
  /** keys into config/messages.ts; the bot keeps one message per key posted and up to date */
  messages?: string[];
}

export interface CategorySpec {
  name: string;
  overwrites?: Overwrites;
  channels: ChannelSpec[];
}

export interface Layout {
  /** Role-level permissions of @everyone. undefined = leave as is. */
  everyone?: { permissions: PermName[] };
  /** Top -> bottom. Bot-managed (integration) roles are never touched. */
  roles: RoleSpec[];
  /** Channels outside any category, shown above categories. */
  channels?: ChannelSpec[];
  /** Top -> bottom. */
  categories: CategorySpec[];
}

export const defineLayout = (l: Layout): Layout => l;

// ---- Snapshot of the live server (plain data, no discord.js objects) ----

export interface RoleSnap {
  id: string;
  name: string;
  color: number;
  hoist: boolean;
  mentionable: boolean;
  permissions: bigint;
  position: number;
  /** integration/bot/booster role */
  managed: boolean;
  isEveryone: boolean;
}

export interface OverwriteSnap {
  id: string;
  kind: 'role' | 'member';
  allow: bigint;
  deny: bigint;
}

export interface ChannelSnap {
  id: string;
  name: string;
  kind: ChannelKind | 'category' | 'other';
  parentId: string | null;
  position: number;
  topic: string | null;
  nsfw: boolean;
  slowmode: number;
  userLimit: number;
  overwrites: OverwriteSnap[];
}

export interface GuildSnap {
  everyoneId: string;
  everyonePermissions: bigint;
  /** position of the bot's highest role; roles at/above it are read-only to the bot */
  botTopPosition: number;
  roles: RoleSnap[];
  channels: ChannelSnap[];
}
