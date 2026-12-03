import {
  ChannelType, EmbedBuilder, PermissionFlagsBits, type Guild, type GuildMember, type TextChannel,
} from 'discord.js';
import { botConfig } from '../config/bot';
import { normName } from './layout/plan';

export const COLORS = { gold: 0xc9a227, red: 0x8e2c2c, green: 0x5b8c5a, blue: 0x3a6ea5, grey: 0x9aa0a6 } as const;

export function textChannelByName(guild: Guild, name: string): TextChannel | undefined {
  return guild.channels.cache.find(
    (c): c is TextChannel => (c.type === ChannelType.GuildText || c.type === ChannelType.GuildAnnouncement) && c.name === normName(name),
  ) as TextChannel | undefined;
}

export const roleByName = (guild: Guild, name: string) =>
  guild.roles.cache.find((r) => r.name.toLowerCase() === name.toLowerCase());

export function isStaff(member: GuildMember): boolean {
  return member.permissions.has(PermissionFlagsBits.ManageMessages) ||
    member.roles.cache.some((r) => (botConfig.roles.staff as readonly string[]).includes(r.name));
}

/** Actor may act on target: higher top role (or owner), never self, never the owner. */
export function outranks(actor: GuildMember, target: GuildMember): string | null {
  if (actor.id === target.id) return 'You can\'t do that to yourself.';
  if (target.id === target.guild.ownerId) return 'You can\'t act on the server owner.';
  if (actor.id !== actor.guild.ownerId && actor.roles.highest.comparePositionTo(target.roles.highest) <= 0) {
    return 'Their highest role is equal to or above yours.';
  }
  return null;
}

async function logTo(guild: Guild, channelName: string, embed: EmbedBuilder) {
  const ch = textChannelByName(guild, channelName);
  if (!ch) return;
  await ch.send({ embeds: [embed.setTimestamp()], allowedMentions: { parse: [] } }).catch((e) => console.warn(`log to #${channelName} failed:`, e.message));
}
export const modLog = (guild: Guild, embed: EmbedBuilder) => logTo(guild, botConfig.channels.modLog, embed);
export const serverLog = (guild: Guild, embed: EmbedBuilder) => logTo(guild, botConfig.channels.serverLog, embed);

export function modEmbed(action: string, target: { id: string; tag?: string }, by: { id: string }, reason?: string | null, color: number = COLORS.red) {
  return new EmbedBuilder()
    .setColor(color)
    .setTitle(action)
    .addFields(
      { name: 'User', value: `<@${target.id}>${target.tag ? ` (${target.tag})` : ''}`, inline: true },
      { name: 'By', value: `<@${by.id}>`, inline: true },
      { name: 'Reason', value: reason || '—' },
    );
}

export const truncate = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
