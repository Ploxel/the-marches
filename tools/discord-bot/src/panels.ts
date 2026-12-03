import {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, type Guild, type MessageCreateOptions,
} from 'discord.js';
import { botConfig } from '../config/bot';
import type { MessageSpec } from '../config/messages';
import { parseColor } from './layout/plan';
import { textChannelByName } from './util';

export const IDS = {
  verify: 'verify',
  selfRole: 'selfrole:',
  ticketOpen: 'ticket:open',
  ticketClose: 'ticket:close',
} as const;

function panel(kind: MessageSpec['panel']): ActionRowBuilder<ButtonBuilder>[] {
  switch (kind) {
    case 'verify':
      return [new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder().setCustomId(IDS.verify).setLabel('Swear fealty').setEmoji('🛡️').setStyle(ButtonStyle.Success))];
    case 'ticket':
      return [new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder().setCustomId(IDS.ticketOpen).setLabel('Open ticket').setEmoji('📨').setStyle(ButtonStyle.Primary))];
    case 'roles': {
      const rows: ActionRowBuilder<ButtonBuilder>[] = [];
      botConfig.selfRoles.slice(0, 25).forEach((r, i) => {
        if (i % 5 === 0) rows.push(new ActionRowBuilder<ButtonBuilder>());
        rows[rows.length - 1]!.addComponents(new ButtonBuilder()
          .setCustomId(`${IDS.selfRole}${r.role}`).setLabel(r.label).setEmoji(r.emoji).setStyle(ButtonStyle.Secondary));
      });
      return rows;
    }
    default:
      return [];
  }
}

/** `{#channel-name}` -> channel mention. */
const linkChannels = (guild: Guild, text: string) =>
  text.replace(/\{#([^}]+)\}/g, (m, name: string) => {
    const ch = textChannelByName(guild, name) ?? guild.channels.cache.find((c) => c.name === name);
    return ch ? `<#${ch.id}>` : m;
  });

export function renderMessage(guild: Guild, spec: MessageSpec): MessageCreateOptions {
  return {
    content: spec.content ? linkChannels(guild, spec.content) : undefined,
    embeds: spec.embeds.map((e) => {
      const b = new EmbedBuilder().setDescription(linkChannels(guild, e.description));
      if (e.title) b.setTitle(e.title);
      if (e.color) b.setColor(parseColor(e.color));
      if (e.fields) b.addFields(e.fields.map((f) => ({ ...f, value: linkChannels(guild, f.value) })));
      if (e.footer) b.setFooter({ text: e.footer });
      if (e.image) b.setImage(e.image);
      return b;
    }),
    components: panel(spec.panel),
    allowedMentions: { parse: [] },
  };
}
