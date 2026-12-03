import { EmbedBuilder, Events, type Client, type Message } from 'discord.js';
import { botConfig } from '../../config/bot';
import { COLORS, isStaff, modLog, truncate } from '../util';
import { SpamTracker, describeViolation, scanContent, type Violation } from './automod-rules';

export function registerAutomod(client: Client): void {
  const cfg = botConfig.automod;
  if (!cfg.enabled) return;
  const spam = new SpamTracker(cfg.spam.messages, cfg.spam.seconds * 1000);
  setInterval(() => spam.sweep(), 60_000).unref();

  client.on(Events.MessageCreate, async (msg: Message) => {
    if (!msg.inGuild() || msg.author.bot || !msg.member || isStaff(msg.member)) return;
    const mentions = msg.mentions.users.size + msg.mentions.roles.size + (msg.mentions.everyone ? 10 : 0);
    let v: Violation | null = scanContent(msg.content, mentions, cfg);
    if (!v && spam.hit(msg.author.id)) v = { kind: 'spam' };
    if (!v) return;

    const what = describeViolation(v);
    await msg.delete().catch(() => {});
    const timeout = v.kind === 'spam' || v.kind === 'mentions';
    if (timeout && msg.member.moderatable) {
      await msg.member.timeout(cfg.timeoutMinutes * 60_000, `Automod: ${what}`).catch(() => {});
    }
    const notice = await msg.channel.send({
      content: `<@${msg.author.id}> your message was removed: ${what.toLowerCase()}.${timeout ? ` Timed out for ${cfg.timeoutMinutes} min.` : ''}`,
      allowedMentions: { users: [msg.author.id] },
    }).catch(() => null);
    if (notice) setTimeout(() => notice.delete().catch(() => {}), 8_000);

    await modLog(msg.guild, new EmbedBuilder()
      .setColor(COLORS.red)
      .setTitle(`Automod: ${what}`)
      .addFields(
        { name: 'User', value: `<@${msg.author.id}> (${msg.author.tag})`, inline: true },
        { name: 'Channel', value: `<#${msg.channelId}>`, inline: true },
        { name: 'Action', value: timeout ? `Deleted + ${cfg.timeoutMinutes} min timeout` : 'Deleted', inline: true },
        { name: 'Content', value: truncate(msg.content || '(empty)', 1000) },
      ));
  });
}
