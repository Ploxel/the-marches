import { EmbedBuilder, Events, type Client } from 'discord.js';
import { botConfig } from '../../config/bot';
import { COLORS, textChannelByName } from '../util';

export function registerWelcome(client: Client): void {
  if (!botConfig.welcome.enabled) return;
  client.on(Events.GuildMemberAdd, async (m) => {
    if (m.user.bot) return;
    const ch = textChannelByName(m.guild, botConfig.channels.welcome);
    const rules = textChannelByName(m.guild, botConfig.channels.rules);
    if (!ch) return;
    await ch.send({
      content: `<@${m.id}>`,
      embeds: [new EmbedBuilder()
        .setColor(COLORS.gold)
        .setDescription(`A new traveller reaches the Marches. Welcome, **${m.displayName}**!${rules ? ` Read <#${rules.id}> and swear fealty to enter.` : ''}`)],
      allowedMentions: { users: [m.id] },
    }).catch((e) => console.warn('welcome failed:', e.message));
  });
}
