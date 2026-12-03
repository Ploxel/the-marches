import { ChannelType, OverwriteType, type Guild, type GuildBasedChannel } from 'discord.js';
import type { ChannelSnap, GuildSnap } from './types';

const KIND: Partial<Record<ChannelType, ChannelSnap['kind']>> = {
  [ChannelType.GuildText]: 'text',
  [ChannelType.GuildVoice]: 'voice',
  [ChannelType.GuildAnnouncement]: 'announcement',
  [ChannelType.GuildForum]: 'forum',
  [ChannelType.GuildStageVoice]: 'stage',
  [ChannelType.GuildCategory]: 'category',
};

function channelSnap(ch: GuildBasedChannel): ChannelSnap | null {
  if (ch.isThread()) return null;
  const any = ch as unknown as { topic?: string | null; nsfw?: boolean; rateLimitPerUser?: number; userLimit?: number };
  return {
    id: ch.id,
    name: ch.name,
    kind: KIND[ch.type] ?? 'other',
    parentId: ch.parentId,
    position: ch.rawPosition,
    topic: any.topic ?? null,
    nsfw: any.nsfw ?? false,
    slowmode: any.rateLimitPerUser ?? 0,
    userLimit: any.userLimit ?? 0,
    overwrites: ch.permissionOverwrites.cache.map((o) => ({
      id: o.id,
      kind: o.type === OverwriteType.Role ? 'role' : 'member',
      allow: o.allow.bitfield,
      deny: o.deny.bitfield,
    })),
  };
}

export async function snapshotGuild(guild: Guild): Promise<GuildSnap> {
  const [roles, channels, me] = await Promise.all([guild.roles.fetch(), guild.channels.fetch(), guild.members.fetchMe()]);
  return {
    everyoneId: guild.roles.everyone.id,
    everyonePermissions: guild.roles.everyone.permissions.bitfield,
    botTopPosition: me.roles.highest.position,
    roles: roles.map((r) => ({
      id: r.id,
      name: r.name,
      color: r.colors.primaryColor,
      hoist: r.hoist,
      mentionable: r.mentionable,
      permissions: r.permissions.bitfield,
      position: r.position,
      managed: r.managed,
      isEveryone: r.id === guild.id,
    })),
    channels: channels.map((c) => (c ? channelSnap(c) : null)).filter((c): c is ChannelSnap => !!c),
  };
}
