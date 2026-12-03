import {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelType, EmbedBuilder, MessageFlags,
  type ButtonInteraction, type ChatInputCommandInteraction, type GuildMember,
} from 'discord.js';
import { botConfig } from '../../config/bot';
import { IDS } from '../panels';
import { store } from '../store';
import { COLORS, isStaff, modLog, roleByName } from '../util';

const ephemeral = { flags: MessageFlags.Ephemeral } as const;

export async function handleButton(i: ButtonInteraction): Promise<void> {
  if (!i.inCachedGuild()) return;
  const member = i.member;
  if (i.customId === IDS.verify) return verify(i, member);
  if (i.customId.startsWith(IDS.selfRole)) return selfRole(i, member, i.customId.slice(IDS.selfRole.length));
  if (i.customId === IDS.ticketOpen) return openTicket(i, member);
  if (i.customId === IDS.ticketClose) return closeTicket(i, member);
}

async function verify(i: ButtonInteraction<'cached'>, member: GuildMember) {
  const role = roleByName(i.guild, botConfig.roles.member);
  if (!role) return void i.reply({ content: 'Member role is missing; tell a Steward.', ...ephemeral });
  if (member.roles.cache.has(role.id)) return void i.reply({ content: 'You have already sworn fealty.', ...ephemeral });
  await member.roles.add(role, 'Accepted the rules');
  await i.reply({ content: 'Welcome, vassal. The Marches are open to you.', ...ephemeral });
}

async function selfRole(i: ButtonInteraction<'cached'>, member: GuildMember, name: string) {
  if (!botConfig.selfRoles.some((r) => r.role === name)) return void i.reply({ content: 'Unknown role.', ...ephemeral });
  const role = roleByName(i.guild, name);
  if (!role) return void i.reply({ content: `Role "${name}" doesn't exist yet.`, ...ephemeral });
  const has = member.roles.cache.has(role.id);
  await (has ? member.roles.remove(role, 'Self role') : member.roles.add(role, 'Self role'));
  await i.reply({ content: `${has ? 'Removed' : 'Added'} **${role.name}**.`, ...ephemeral });
}

async function openTicket(i: ButtonInteraction<'cached'>, member: GuildMember) {
  const open = store.openTicketOf(member.id);
  if (open && i.guild.channels.cache.has(open.threadId)) {
    return void i.reply({ content: `You already have an open ticket: <#${open.threadId}>`, ...ephemeral });
  }
  if (i.channel?.type !== ChannelType.GuildText) return void i.reply({ content: 'Tickets only work in a text channel.', ...ephemeral });
  await i.deferReply(ephemeral);
  const n = store.nextTicketNumber();
  const thread = await i.channel.threads.create({
    name: `ticket-${n}-${member.user.username}`.slice(0, 100),
    type: ChannelType.PrivateThread,
    invitable: false,
    reason: `Ticket by ${member.user.tag}`,
  });
  await thread.members.add(member.id);
  store.addTicket({ threadId: thread.id, userId: member.id, number: n, openedAt: new Date().toISOString() });
  const staffRoles = botConfig.roles.staff.map((s) => roleByName(i.guild, s)).filter((r) => !!r);
  await thread.send({
    content: `<@${member.id}> ${staffRoles.map((r) => `<@&${r.id}>`).join(' ')}`,
    embeds: [new EmbedBuilder().setColor(COLORS.gold).setTitle(`Ticket #${n}`)
      .setDescription('Describe your issue. A Steward will answer here. Press **Close** when done.')],
    components: [new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder().setCustomId(IDS.ticketClose).setLabel('Close').setEmoji('🔒').setStyle(ButtonStyle.Danger))],
    allowedMentions: { users: [member.id], roles: staffRoles.map((r) => r.id) },
  });
  await i.editReply(`Ticket opened: <#${thread.id}>`);
  await modLog(i.guild, new EmbedBuilder().setColor(COLORS.blue).setTitle(`Ticket #${n} opened`)
    .setDescription(`<@${member.id}> — <#${thread.id}>`));
}

export async function closeTicket(i: ButtonInteraction<'cached'> | ChatInputCommandInteraction<'cached'>, member: GuildMember) {
  const ch = i.channel;
  const t = ch?.isThread() ? store.ticket(ch.id) : undefined;
  if (!ch?.isThread() || !t) return void i.reply({ content: 'This is not a ticket.', ...ephemeral });
  if (t.userId !== member.id && !isStaff(member)) return void i.reply({ content: 'Only the author or staff can close it.', ...ephemeral });
  await i.reply({ content: `Ticket closed by <@${member.id}>.`, allowedMentions: { parse: [] } });
  store.closeTicket(ch.id);
  await ch.setLocked(true).catch(() => {});
  await ch.setArchived(true).catch(() => {});
  await modLog(i.guild, new EmbedBuilder().setColor(COLORS.grey).setTitle(`Ticket #${t.number} closed`)
    .setDescription(`By <@${member.id}> — <#${ch.id}>`));
}
