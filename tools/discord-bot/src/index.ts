import { Client, Events, GatewayIntentBits, MessageFlags, Partials } from 'discord.js';
import { commandMap, commands } from './commands';
import { env } from './env';
import { registerAutomod } from './features/automod';
import { handleButton } from './features/buttons';
import { registerLogging } from './features/logging';
import { registerWelcome } from './features/welcome';

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMembers, // privileged: enable in the Developer Portal
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent, // privileged: needed by automod and edit/delete logs
    GatewayIntentBits.GuildModeration,
  ],
  partials: [Partials.Message, Partials.Channel, Partials.GuildMember],
});

client.once(Events.ClientReady, async (c) => {
  const guild = await c.guilds.fetch(env.guildId).catch(() => null);
  if (!guild) {
    console.error(`Bot is not in guild ${env.guildId}. Invite it first (see README).`);
    process.exit(1);
  }
  await guild.channels.fetch();
  await guild.roles.fetch();
  // Guild-scoped registration is instant (global commands take up to an hour).
  await guild.commands.set(commands.map((cmd) => cmd.data.toJSON()));
  console.log(`Ready as ${c.user.tag} in "${guild.name}" with ${commands.length} commands.`);
});

client.on(Events.InteractionCreate, async (i) => {
  if (i.guildId !== env.guildId) return;
  try {
    if (i.isChatInputCommand() && i.inCachedGuild()) {
      await commandMap.get(i.commandName)?.execute(i);
    } else if (i.isButton()) {
      await handleButton(i);
    }
  } catch (e) {
    console.error(e);
    if (!i.isRepliable()) return;
    const msg = { content: `Error: ${(e as Error).message}`.slice(0, 1900), flags: MessageFlags.Ephemeral } as const;
    await (i.deferred || i.replied ? i.followUp(msg) : i.reply(msg)).catch(() => {});
  }
});

registerAutomod(client);
registerLogging(client);
registerWelcome(client);

process.on('unhandledRejection', (e) => console.error('unhandledRejection', e));
for (const sig of ['SIGINT', 'SIGTERM'] as const) process.on(sig, () => { void client.destroy().finally(() => process.exit(0)); });

await client.login(env.token);
