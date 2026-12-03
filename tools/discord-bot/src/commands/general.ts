import {
  AttachmentBuilder, ButtonBuilder, ButtonStyle, ActionRowBuilder, ChannelType, ComponentType, EmbedBuilder,
  MessageFlags, PermissionFlagsBits as P, SlashCommandBuilder, type GuildTextBasedChannel,
} from 'discord.js';
import { botConfig } from '../../config/bot';
import layout from '../../config/layout';
import { closeTicket } from '../features/buttons';
import { applyLayout, grantMemberRole, planFor, syncMessages } from '../layout/apply';
import { exportLayout, layoutToSource } from '../layout/export';
import { formatPlan } from '../layout/plan';
import { snapshotGuild } from '../layout/snapshot';
import { COLORS, modLog, truncate } from '../util';
import type { Command } from './types';

const ephemeral = { flags: MessageFlags.Ephemeral } as const;

/** Long text as a code block, or as a file when it doesn't fit. */
function block(text: string, file: string) {
  return text.length <= 1900
    ? { content: `\`\`\`diff\n${text}\n\`\`\``, files: [] }
    : { content: 'Output attached.', files: [new AttachmentBuilder(Buffer.from(text), { name: file })] };
}

const ping: Command = {
  data: new SlashCommandBuilder().setName('ping').setDescription('Bot latency'),
  async execute(i) {
    await i.reply({ content: `Pong. Gateway ${i.client.ws.ping} ms.`, ...ephemeral });
  },
};

const userinfo: Command = {
  data: new SlashCommandBuilder().setName('userinfo').setDescription('Info about a member')
    .addUserOption((o) => o.setName('user').setDescription('Member (default: you)')),
  async execute(i) {
    const user = i.options.getUser('user') ?? i.user;
    const m = await i.guild.members.fetch(user.id).catch(() => null);
    const e = new EmbedBuilder().setColor(m?.displayColor || COLORS.gold).setTitle(user.tag).setThumbnail(user.displayAvatarURL())
      .addFields(
        { name: 'Id', value: user.id, inline: true },
        { name: 'Created', value: `<t:${Math.floor(user.createdTimestamp / 1000)}:R>`, inline: true },
      );
    if (m) {
      e.addFields(
        { name: 'Joined', value: m.joinedTimestamp ? `<t:${Math.floor(m.joinedTimestamp / 1000)}:R>` : '—', inline: true },
        { name: 'Roles', value: truncate(m.roles.cache.filter((r) => r.id !== i.guild.id).sort((a, b) => b.position - a.position).map((r) => `<@&${r.id}>`).join(' ') || '—', 1000) },
      );
    }
    await i.reply({ embeds: [e], ...ephemeral });
  },
};

const serverinfo: Command = {
  data: new SlashCommandBuilder().setName('serverinfo').setDescription('Info about the server'),
  async execute(i) {
    const g = i.guild;
    await i.reply({
      embeds: [new EmbedBuilder().setColor(COLORS.gold).setTitle(g.name).setThumbnail(g.iconURL())
        .addFields(
          { name: 'Members', value: String(g.memberCount), inline: true },
          { name: 'Channels', value: String(g.channels.cache.size), inline: true },
          { name: 'Roles', value: String(g.roles.cache.size), inline: true },
          { name: 'Created', value: `<t:${Math.floor(g.createdTimestamp / 1000)}:D>`, inline: true },
          { name: 'Boosts', value: `${g.premiumSubscriptionCount ?? 0} (tier ${g.premiumTier})`, inline: true },
        )],
      ...ephemeral,
    });
  },
};

const announce: Command = {
  data: new SlashCommandBuilder().setName('announce').setDescription('Post an announcement embed')
    .addChannelOption((o) => o.setName('channel').setDescription('Where').setRequired(true).addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement))
    .addStringOption((o) => o.setName('title').setDescription('Title').setRequired(true).setMaxLength(256))
    .addStringOption((o) => o.setName('message').setDescription('Body; use \\n for new lines').setRequired(true).setMaxLength(4000))
    .addRoleOption((o) => o.setName('ping').setDescription('Role to ping'))
    .addStringOption((o) => o.setName('image').setDescription('Image URL'))
    .addBooleanOption((o) => o.setName('publish').setDescription('Crosspost (announcement channels)'))
    .setDefaultMemberPermissions(P.MentionEveryone),
  async execute(i) {
    const ch = i.options.getChannel('channel', true) as GuildTextBasedChannel;
    const role = i.options.getRole('ping');
    const image = i.options.getString('image');
    const e = new EmbedBuilder().setColor(COLORS.gold).setTitle(i.options.getString('title', true))
      .setDescription(i.options.getString('message', true).replace(/\\n/g, '\n'))
      .setFooter({ text: `— ${i.member.displayName}` }).setTimestamp();
    if (image) e.setImage(image);
    const msg = await ch.send({
      content: role ? (role.id === i.guild.id ? '@everyone' : `<@&${role.id}>`) : undefined,
      embeds: [e],
      allowedMentions: role ? (role.id === i.guild.id ? { parse: ['everyone'] } : { roles: [role.id] }) : { parse: [] },
    });
    if (i.options.getBoolean('publish') && msg.crosspostable) await msg.crosspost().catch(() => {});
    await i.reply({ content: `Posted: ${msg.url}`, ...ephemeral });
  },
};

const ticket: Command = {
  data: new SlashCommandBuilder().setName('ticket').setDescription('Tickets')
    .addSubcommand((s) => s.setName('close').setDescription('Close the ticket you are in'))
    .addSubcommand((s) => s.setName('add').setDescription('Add someone to this ticket')
      .addUserOption((o) => o.setName('user').setDescription('User').setRequired(true))),
  async execute(i) {
    if (i.options.getSubcommand() === 'close') return closeTicket(i, i.member);
    if (!i.channel?.isThread() || !i.member.permissions.has(P.ManageThreads)) return i.reply({ content: 'Staff only, inside a ticket.', ...ephemeral });
    const user = i.options.getUser('user', true);
    await i.channel.members.add(user.id);
    await i.reply({ content: `Added <@${user.id}>.`, allowedMentions: { parse: [] } });
  },
};

const server: Command = {
  data: new SlashCommandBuilder().setName('server').setDescription('Manage the server layout (config/layout.ts)')
    .addSubcommand((s) => s.setName('plan').setDescription('Show what apply would change')
      .addBooleanOption((o) => o.setName('prune').setDescription('Also list deletions of things not in the layout')))
    .addSubcommand((s) => s.setName('apply').setDescription('Make the server match the layout (asks to confirm)')
      .addBooleanOption((o) => o.setName('prune').setDescription('DELETE roles/channels not in the layout')))
    .addSubcommand((s) => s.setName('export').setDescription('Download the current server as a layout file'))
    .addSubcommand((s) => s.setName('sync-messages').setDescription('Post/update the managed messages (rules, panels…)'))
    .addSubcommand((s) => s.setName('grant-members').setDescription(`Give the member role to every human member who lacks it`))
    .setDefaultMemberPermissions(P.Administrator),
  async execute(i) {
    const sub = i.options.getSubcommand();
    const prune = i.options.getBoolean('prune') ?? false;
    await i.deferReply(ephemeral);

    if (sub === 'plan') {
      return i.editReply(block(formatPlan(await planFor(i.guild, layout, prune)), 'plan.txt'));
    }
    if (sub === 'export') {
      const src = layoutToSource(exportLayout(await snapshotGuild(i.guild)));
      return i.editReply({ content: 'Current server as a layout:', files: [new AttachmentBuilder(Buffer.from(src), { name: 'layout.exported.ts' })] });
    }
    if (sub === 'sync-messages') {
      const r = await syncMessages(i.guild, layout);
      return i.editReply(block([...r.done, ...r.failed.map((f) => `FAIL ${f}`)].join('\n') || 'No managed messages.', 'sync.txt'));
    }
    if (sub === 'grant-members') {
      const n = await grantMemberRole(i.guild, botConfig.roles.member);
      return i.editReply(`Gave **${botConfig.roles.member}** to ${n} member(s).`);
    }

    // apply
    const plan = await planFor(i.guild, layout, prune);
    if (!plan.ops.length) {
      await i.editReply(block(formatPlan(plan), 'plan.txt'));
      const r = await syncMessages(i.guild, layout);
      return i.followUp({ content: `Layout already matches. Messages: ${r.done.length} ok, ${r.failed.length} failed.`, ...ephemeral });
    }
    const deletes = plan.ops.filter((o) => o.kind.endsWith('.delete')).length;
    const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder().setCustomId('apply:yes').setLabel(`Apply ${plan.ops.length} change(s)${deletes ? `, ${deletes} DELETE` : ''}`).setStyle(deletes ? ButtonStyle.Danger : ButtonStyle.Success),
      new ButtonBuilder().setCustomId('apply:no').setLabel('Cancel').setStyle(ButtonStyle.Secondary));
    const msg = await i.editReply({ ...block(formatPlan(plan), 'plan.txt'), components: [row] });
    const click = await msg.awaitMessageComponent({ componentType: ComponentType.Button, filter: (b) => b.user.id === i.user.id, time: 120_000 }).catch(() => null);
    if (!click || click.customId !== 'apply:yes') {
      return i.editReply({ components: [], content: `${msg.content}\nCancelled.`.slice(0, 2000) });
    }
    await click.update({ components: [], content: 'Applying…', files: [] });
    const res = await applyLayout(i.guild, layout, { prune });
    const report = [
      `Done: ${res.done.length}, failed: ${res.failed.length}`,
      ...res.failed.map((f) => `FAIL ${f}`),
      ...res.warnings.map((w) => `! ${w}`),
    ].join('\n');
    await i.editReply(block(report, 'apply.txt'));
    await modLog(i.guild, new EmbedBuilder().setColor(COLORS.blue).setTitle('Layout applied')
      .setDescription(`By <@${i.user.id}>: ${res.done.length} change(s), ${res.failed.length} failed${prune ? ', prune on' : ''}.`));
  },
};

export const generalCommands: Command[] = [ping, userinfo, serverinfo, announce, ticket, server];
