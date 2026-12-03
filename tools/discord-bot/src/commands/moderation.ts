import {
  ChannelType, EmbedBuilder, MessageFlags, PermissionFlagsBits as P, SlashCommandBuilder,
  type ChatInputCommandInteraction, type GuildMember, type GuildTextBasedChannel,
} from 'discord.js';
import { botConfig } from '../../config/bot';
import { store } from '../store';
import { COLORS, modEmbed, modLog, outranks, roleByName } from '../util';
import type { Command } from './types';

type I = ChatInputCommandInteraction<'cached'>;
const ephemeral = { flags: MessageFlags.Ephemeral } as const;
const fail = (i: I, msg: string) => i.reply({ content: msg, ...ephemeral });

async function targetMember(i: I): Promise<GuildMember | null> {
  const user = i.options.getUser('user', true);
  return i.guild.members.fetch(user.id).catch(() => null);
}

async function dm(member: GuildMember, text: string) {
  await member.send(`**${member.guild.name}**: ${text}`).catch(() => {});
}

const ban: Command = {
  data: new SlashCommandBuilder().setName('ban').setDescription('Ban a user')
    .addUserOption((o) => o.setName('user').setDescription('User').setRequired(true))
    .addStringOption((o) => o.setName('reason').setDescription('Reason').setMaxLength(400))
    .addIntegerOption((o) => o.setName('delete_days').setDescription('Delete their messages from the last N days').setMinValue(0).setMaxValue(7))
    .setDefaultMemberPermissions(P.BanMembers),
  async execute(i) {
    const user = i.options.getUser('user', true);
    const reason = i.options.getString('reason');
    const member = await i.guild.members.fetch(user.id).catch(() => null);
    if (member) {
      const why = outranks(i.member, member);
      if (why) return fail(i, why);
      if (!member.bannable) return fail(i, 'I can\'t ban them (role above mine).');
      await dm(member, `you were banned. Reason: ${reason ?? '—'}`);
    }
    await i.guild.members.ban(user, { reason: reason ?? undefined, deleteMessageSeconds: (i.options.getInteger('delete_days') ?? 0) * 86_400 });
    await i.reply({ content: `Banned **${user.tag}**.`, ...ephemeral });
    await modLog(i.guild, modEmbed('Ban', { id: user.id, tag: user.tag }, i.user, reason));
  },
};

const unban: Command = {
  data: new SlashCommandBuilder().setName('unban').setDescription('Unban a user by id')
    .addStringOption((o) => o.setName('user_id').setDescription('User id').setRequired(true))
    .addStringOption((o) => o.setName('reason').setDescription('Reason').setMaxLength(400))
    .setDefaultMemberPermissions(P.BanMembers),
  async execute(i) {
    const id = i.options.getString('user_id', true).trim();
    const reason = i.options.getString('reason');
    const ok = await i.guild.members.unban(id, reason ?? undefined).then(() => true, () => false);
    if (!ok) return fail(i, 'Not banned or unknown id.');
    await i.reply({ content: `Unbanned <@${id}>.`, ...ephemeral });
    await modLog(i.guild, modEmbed('Unban', { id }, i.user, reason, COLORS.green));
  },
};

const kick: Command = {
  data: new SlashCommandBuilder().setName('kick').setDescription('Kick a member')
    .addUserOption((o) => o.setName('user').setDescription('Member').setRequired(true))
    .addStringOption((o) => o.setName('reason').setDescription('Reason').setMaxLength(400))
    .setDefaultMemberPermissions(P.KickMembers),
  async execute(i) {
    const member = await targetMember(i);
    if (!member) return fail(i, 'Not a member.');
    const why = outranks(i.member, member);
    if (why) return fail(i, why);
    if (!member.kickable) return fail(i, 'I can\'t kick them (role above mine).');
    const reason = i.options.getString('reason');
    await dm(member, `you were kicked. Reason: ${reason ?? '—'}`);
    await member.kick(reason ?? undefined);
    await i.reply({ content: `Kicked **${member.user.tag}**.`, ...ephemeral });
    await modLog(i.guild, modEmbed('Kick', { id: member.id, tag: member.user.tag }, i.user, reason));
  },
};

const timeout: Command = {
  data: new SlashCommandBuilder().setName('timeout').setDescription('Time out a member')
    .addUserOption((o) => o.setName('user').setDescription('Member').setRequired(true))
    .addIntegerOption((o) => o.setName('minutes').setDescription('Duration (max 40320 = 28 days)').setRequired(true).setMinValue(1).setMaxValue(40_320))
    .addStringOption((o) => o.setName('reason').setDescription('Reason').setMaxLength(400))
    .setDefaultMemberPermissions(P.ModerateMembers),
  async execute(i) {
    const member = await targetMember(i);
    if (!member) return fail(i, 'Not a member.');
    const why = outranks(i.member, member);
    if (why) return fail(i, why);
    if (!member.moderatable) return fail(i, 'I can\'t time them out.');
    const minutes = i.options.getInteger('minutes', true);
    const reason = i.options.getString('reason');
    await member.timeout(minutes * 60_000, reason ?? undefined);
    await dm(member, `you were timed out for ${minutes} min. Reason: ${reason ?? '—'}`);
    await i.reply({ content: `Timed out **${member.user.tag}** for ${minutes} min.`, ...ephemeral });
    await modLog(i.guild, modEmbed(`Timeout (${minutes} min)`, { id: member.id, tag: member.user.tag }, i.user, reason));
  },
};

const untimeout: Command = {
  data: new SlashCommandBuilder().setName('untimeout').setDescription('Remove a timeout')
    .addUserOption((o) => o.setName('user').setDescription('Member').setRequired(true))
    .setDefaultMemberPermissions(P.ModerateMembers),
  async execute(i) {
    const member = await targetMember(i);
    if (!member?.moderatable) return fail(i, 'Not a member or I can\'t modify them.');
    await member.timeout(null);
    await i.reply({ content: `Timeout removed for **${member.user.tag}**.`, ...ephemeral });
    await modLog(i.guild, modEmbed('Timeout removed', { id: member.id, tag: member.user.tag }, i.user, null, COLORS.green));
  },
};

const warn: Command = {
  data: new SlashCommandBuilder().setName('warn').setDescription('Warn a member (escalates automatically)')
    .addUserOption((o) => o.setName('user').setDescription('Member').setRequired(true))
    .addStringOption((o) => o.setName('reason').setDescription('Reason').setRequired(true).setMaxLength(400))
    .setDefaultMemberPermissions(P.ModerateMembers),
  async execute(i) {
    const member = await targetMember(i);
    if (!member) return fail(i, 'Not a member.');
    const why = outranks(i.member, member);
    if (why) return fail(i, why);
    const reason = i.options.getString('reason', true);
    const list = store.addWarning(member.id, reason, i.user.id);
    const { timeoutAt, timeoutMinutes, kickAt } = botConfig.warnings;
    let extra = '';
    if (kickAt > 0 && list.length >= kickAt && member.kickable) {
      await dm(member, `you were kicked after ${list.length} warnings. Last: ${reason}`);
      await member.kick(`${list.length} warnings`);
      extra = ' → kicked';
    } else if (list.length >= timeoutAt && member.moderatable) {
      await member.timeout(timeoutMinutes * 60_000, `${list.length} warnings`);
      await dm(member, `warning #${list.length}: ${reason}. Timed out for ${timeoutMinutes} min.`);
      extra = ` → ${timeoutMinutes} min timeout`;
    } else {
      await dm(member, `warning #${list.length}: ${reason}`);
    }
    await i.reply({ content: `Warned **${member.user.tag}** (#${list.length})${extra}.`, ...ephemeral });
    await modLog(i.guild, modEmbed(`Warning #${list.length}${extra}`, { id: member.id, tag: member.user.tag }, i.user, reason, COLORS.gold));
  },
};

const warnings: Command = {
  data: new SlashCommandBuilder().setName('warnings').setDescription('List warnings of a user')
    .addUserOption((o) => o.setName('user').setDescription('User').setRequired(true))
    .setDefaultMemberPermissions(P.ModerateMembers),
  async execute(i) {
    const user = i.options.getUser('user', true);
    const list = store.warnings(user.id);
    const body = list.length
      ? list.slice(-20).map((w) => `**#${w.id}** <t:${Math.floor(Date.parse(w.at) / 1000)}:d> by <@${w.by}>: ${w.reason}`).join('\n')
      : 'No warnings.';
    await i.reply({ embeds: [new EmbedBuilder().setColor(COLORS.gold).setTitle(`Warnings: ${user.tag} (${list.length})`).setDescription(body)], ...ephemeral });
  },
};

const clearwarnings: Command = {
  data: new SlashCommandBuilder().setName('clearwarnings').setDescription('Clear all warnings of a user')
    .addUserOption((o) => o.setName('user').setDescription('User').setRequired(true))
    .setDefaultMemberPermissions(P.BanMembers),
  async execute(i) {
    const user = i.options.getUser('user', true);
    const n = store.clearWarnings(user.id);
    await i.reply({ content: `Cleared ${n} warning(s) for **${user.tag}**.`, ...ephemeral });
    await modLog(i.guild, modEmbed(`Warnings cleared (${n})`, { id: user.id, tag: user.tag }, i.user, null, COLORS.green));
  },
};

const purge: Command = {
  data: new SlashCommandBuilder().setName('purge').setDescription('Bulk-delete recent messages (< 14 days old)')
    .addIntegerOption((o) => o.setName('count').setDescription('How many (1-100)').setRequired(true).setMinValue(1).setMaxValue(100))
    .addUserOption((o) => o.setName('user').setDescription('Only messages from this user'))
    .setDefaultMemberPermissions(P.ManageMessages),
  async execute(i) {
    const ch = i.channel;
    if (!ch || !('bulkDelete' in ch)) return fail(i, 'Not here.');
    await i.deferReply(ephemeral);
    const count = i.options.getInteger('count', true);
    const user = i.options.getUser('user');
    const fetched = await ch.messages.fetch({ limit: 100 });
    const targets = [...(user ? fetched.filter((m) => m.author.id === user.id) : fetched).values()].slice(0, count);
    const deleted = await ch.bulkDelete(targets, true);
    await i.editReply(`Deleted ${deleted.size} message(s).`);
    await modLog(i.guild, new EmbedBuilder().setColor(COLORS.red).setTitle('Purge')
      .setDescription(`<@${i.user.id}> deleted ${deleted.size} message(s) in <#${ch.id}>${user ? ` from <@${user.id}>` : ''}.`));
  },
};

const slowmode: Command = {
  data: new SlashCommandBuilder().setName('slowmode').setDescription('Set channel slowmode')
    .addIntegerOption((o) => o.setName('seconds').setDescription('0 to disable, max 21600').setRequired(true).setMinValue(0).setMaxValue(21_600))
    .addChannelOption((o) => o.setName('channel').setDescription('Channel (default: here)').addChannelTypes(ChannelType.GuildText, ChannelType.GuildForum))
    .setDefaultMemberPermissions(P.ManageChannels),
  async execute(i) {
    const ch = (i.options.getChannel('channel') ?? i.channel) as GuildTextBasedChannel | null;
    if (!ch || !('setRateLimitPerUser' in ch)) return fail(i, 'Not a text channel.');
    const s = i.options.getInteger('seconds', true);
    await ch.setRateLimitPerUser(s);
    await i.reply({ content: `Slowmode in <#${ch.id}>: ${s ? `${s}s` : 'off'}.`, ...ephemeral });
  },
};

function lockCommand(lock: boolean): Command {
  return {
    data: new SlashCommandBuilder().setName(lock ? 'lock' : 'unlock').setDescription(lock ? 'Stop members from posting in a channel' : 'Undo /lock')
      .addChannelOption((o) => o.setName('channel').setDescription('Channel (default: here)').addChannelTypes(ChannelType.GuildText))
      .addStringOption((o) => o.setName('reason').setDescription('Reason').setMaxLength(400))
      .setDefaultMemberPermissions(P.ManageChannels),
    async execute(i) {
      const ch = i.options.getChannel('channel') ?? i.channel;
      if (!ch || ch.type !== ChannelType.GuildText) return fail(i, 'Not a text channel.');
      const reason = i.options.getString('reason') ?? undefined;
      const targets = [i.guild.roles.everyone, roleByName(i.guild, botConfig.roles.member)].filter((r) => !!r);
      // null = back to inherit; note `layout apply` resets channel overwrites to the layout anyway
      for (const r of targets) await ch.permissionOverwrites.edit(r, { SendMessages: lock ? false : null }, { reason });
      await i.reply({ content: `${lock ? '🔒 Locked' : '🔓 Unlocked'} <#${ch.id}>.`, ...ephemeral });
      await ch.send(lock ? `🔒 Channel locked by staff.${reason ? ` Reason: ${reason}` : ''}` : '🔓 Channel unlocked.').catch(() => {});
      await modLog(i.guild, new EmbedBuilder().setColor(lock ? COLORS.red : COLORS.green).setTitle(lock ? 'Lock' : 'Unlock')
        .setDescription(`<#${ch.id}> by <@${i.user.id}>${reason ? `: ${reason}` : ''}`));
    },
  };
}

export const moderationCommands: Command[] = [ban, unban, kick, timeout, untimeout, warn, warnings, clearwarnings, purge, slowmode, lockCommand(true), lockCommand(false)];
