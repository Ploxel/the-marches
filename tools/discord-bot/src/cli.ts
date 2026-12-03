/**
 * npm run layout -- plan [--prune]
 * npm run layout -- apply [--prune] [--yes] [--grant-members]
 * npm run layout -- export [file]          (default config/layout.exported.ts)
 * npm run layout -- sync-messages
 * npm run layout -- grant-members
 */
import { writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline/promises';
import { Client, GatewayIntentBits } from 'discord.js';
import { botConfig } from '../config/bot';
import layout from '../config/layout';
import { applyLayout, grantMemberRole, planFor, syncMessages } from './layout/apply';
import { exportLayout, layoutToSource } from './layout/export';
import { formatPlan } from './layout/plan';
import { snapshotGuild } from './layout/snapshot';
import { env } from './env';

const [cmd = 'plan', ...rest] = process.argv.slice(2);
const flags = new Set(rest.filter((a) => a.startsWith('--')));
const args = rest.filter((a) => !a.startsWith('--'));
const prune = flags.has('--prune');

const client = new Client({ intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMembers] });
await client.login(env.token);
const guild = await client.guilds.fetch(env.guildId);
await guild.channels.fetch();

try {
  switch (cmd) {
    case 'plan':
      console.log(formatPlan(await planFor(guild, layout, prune)));
      break;
    case 'apply': {
      const plan = await planFor(guild, layout, prune);
      console.log(formatPlan(plan));
      if (plan.ops.length && !flags.has('--yes')) {
        const rl = createInterface({ input: process.stdin, output: process.stdout });
        const ok = (await rl.question(`\nApply ${plan.ops.length} change(s) to "${guild.name}"? Type "yes": `)).trim() === 'yes';
        rl.close();
        if (!ok) { console.log('Cancelled.'); break; }
      }
      const res = await applyLayout(guild, layout, { prune, log: console.log });
      console.log(`\nDone: ${res.done.length}, failed: ${res.failed.length}`);
      for (const w of res.warnings) console.log(`! ${w}`);
      if (flags.has('--grant-members')) console.log(`Granted member role to ${await grantMemberRole(guild, botConfig.roles.member, console.log)} member(s).`);
      if (res.failed.length) process.exitCode = 1;
      break;
    }
    case 'export': {
      const file = args[0] ?? 'config/layout.exported.ts';
      writeFileSync(file, layoutToSource(exportLayout(await snapshotGuild(guild))));
      console.log(`Wrote ${file}`);
      break;
    }
    case 'sync-messages': {
      const r = await syncMessages(guild, layout, console.log);
      if (r.failed.length) process.exitCode = 1;
      break;
    }
    case 'grant-members':
      console.log(`Granted member role to ${await grantMemberRole(guild, botConfig.roles.member, console.log)} member(s).`);
      break;
    default:
      console.error(`Unknown command "${cmd}". Use plan | apply | export | sync-messages | grant-members.`);
      process.exitCode = 2;
  }
} finally {
  await client.destroy();
}
