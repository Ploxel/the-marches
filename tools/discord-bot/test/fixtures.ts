import { PermissionFlagsBits as P } from 'discord.js';
import type { ChannelSnap, GuildSnap, RoleSnap } from '../src/layout/types';

let n = 1000n;
export const id = () => String(n++);

export function role(name: string, position: number, extra: Partial<RoleSnap> = {}): RoleSnap {
  return { id: id(), name, color: 0, hoist: false, mentionable: false, permissions: 0n, position, managed: false, isEveryone: false, ...extra };
}
export function channel(name: string, kind: ChannelSnap['kind'], position: number, extra: Partial<ChannelSnap> = {}): ChannelSnap {
  return { id: id(), name, kind, parentId: null, position, topic: null, nsfw: false, slowmode: 0, userLimit: 0, overwrites: [], ...extra };
}

/** A small "messy" existing server. */
export function sampleGuild(): GuildSnap {
  const everyone = role('@everyone', 0, { isEveryone: true, permissions: P.ViewChannel | P.SendMessages });
  const bot = role('Marches Bot', 5, { managed: true, permissions: P.Administrator });
  const mod = role('moderator', 3);
  const member = role('Vassal', 2, { permissions: P.ViewChannel });
  const old = role('old-role', 1);
  const cat = channel('Text Channels', 'category', 0);
  const general = channel('general', 'text', 0, { parentId: cat.id });
  const voice = channel('General', 'voice', 1, { parentId: cat.id });
  return {
    everyoneId: everyone.id,
    everyonePermissions: everyone.permissions,
    botTopPosition: bot.position,
    roles: [everyone, bot, mod, member, old],
    channels: [cat, general, voice],
  };
}
