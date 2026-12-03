import { EmbedBuilder, Events, type Client } from 'discord.js';
import { COLORS, serverLog, truncate } from '../util';

export function registerLogging(client: Client): void {
  client.on(Events.MessageDelete, async (msg) => {
    if (!msg.inGuild() || msg.author?.bot) return;
    await serverLog(msg.guild, new EmbedBuilder()
      .setColor(COLORS.red)
      .setTitle('Message deleted')
      .addFields(
        { name: 'Author', value: msg.author ? `<@${msg.author.id}> (${msg.author.tag})` : 'unknown (not cached)', inline: true },
        { name: 'Channel', value: `<#${msg.channelId}>`, inline: true },
        { name: 'Content', value: truncate(msg.content || (msg.partial ? '(not cached)' : '(no text)'), 1000) },
      ));
  });

  client.on(Events.MessageUpdate, async (before, after) => {
    if (!after.inGuild() || after.author.bot || before.content === after.content || before.partial) return;
    await serverLog(after.guild, new EmbedBuilder()
      .setColor(COLORS.blue)
      .setTitle('Message edited')
      .setURL(after.url)
      .addFields(
        { name: 'Author', value: `<@${after.author.id}>`, inline: true },
        { name: 'Channel', value: `<#${after.channelId}>`, inline: true },
        { name: 'Before', value: truncate(before.content || '(empty)', 1000) },
        { name: 'After', value: truncate(after.content || '(empty)', 1000) },
      ));
  });

  client.on(Events.GuildMemberAdd, async (m) => {
    const ageDays = Math.floor((Date.now() - m.user.createdTimestamp) / 86_400_000);
    await serverLog(m.guild, new EmbedBuilder()
      .setColor(COLORS.green)
      .setTitle('Member joined')
      .setThumbnail(m.user.displayAvatarURL())
      .setDescription(`<@${m.id}> (${m.user.tag})\nAccount age: ${ageDays} days${ageDays < 7 ? ' ⚠️ new account' : ''}\nMembers: ${m.guild.memberCount}`));
  });

  client.on(Events.GuildMemberRemove, async (m) => {
    await serverLog(m.guild, new EmbedBuilder()
      .setColor(COLORS.grey)
      .setTitle('Member left')
      .setDescription(`<@${m.id}> (${m.user.tag})\nRoles: ${m.roles?.cache.filter((r) => r.id !== m.guild.id).map((r) => r.name).join(', ') || '—'}`));
  });
}
