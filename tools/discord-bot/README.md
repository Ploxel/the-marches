# The Marches — Discord bot

Single-server bot: the server layout as code (roles, categories, channels, permissions, pinned panels), moderation, automod, logs, verification, self-roles and tickets.

Standalone package; it does not touch the game build. Node 22.9+.

## Setup

1. https://discord.com/developers/applications → **New Application** → **Bot**:
   - **Reset Token** → copy it.
   - Enable **Server Members Intent** and **Message Content Intent**.
2. Invite it (replace `APP_ID`), Administrator is simplest because the layout manages every channel:
   `https://discord.com/oauth2/authorize?client_id=APP_ID&scope=bot+applications.commands&permissions=8`
3. **Server Settings → Roles**: drag the bot's role to the **top**. The bot can only edit roles below its own.
4. Optional but recommended: **Server Settings → Enable Community** (needed for announcement and forum channels; without it they are created as text channels and a warning is shown).
5. ```sh
   cd tools/discord-bot
   npm install
   cp .env.example .env   # fill DISCORD_TOKEN and GUILD_ID
   npm start
   ```
   Slash commands register on start (guild-scoped, instant).

## Reshaping the server

`config/layout.ts` is the source of truth. Existing roles/channels are matched by name and edited in place (history and pins kept).

```sh
npm run layout -- export          # current server -> config/layout.exported.ts (start from what you have)
npm run layout -- plan            # dry run: what would change
npm run layout -- apply           # asks for "yes", then applies + posts/updates panels
npm run layout -- apply --prune   # also DELETES roles/channels not in the layout
npm run layout -- grant-members   # give the member role to all current humans
```

Same from Discord (admins only): `/server plan|apply|export|sync-messages|grant-members`. `apply` shows the plan and a confirm button.

**First apply on an existing server:** the layout hides everything from `@everyone` except *The Gate*; members see the rest through the **Vassal** role. Run `apply --grant-members` (or `/server grant-members` right after) or current members lose access until they press *Swear fealty*.

Rules:
- Nothing is deleted without `--prune`. Bot/integration roles are never touched.
- Channel permissions are enforced exactly as the layout says (per-member overwrites are kept). `/lock` changes are reverted by the next apply.
- `topic`, `slowmode`, etc. left out of a channel = not managed.
- Panels and rules text live in `config/messages.ts`; channels list them in `messages: [...]`. The bot edits its own message in place.

## Behaviour (config/bot.ts)

| Feature | What it does |
|---|---|
| Verification | *Swear fealty* button in #rules gives **Vassal** |
| Self-roles | Buttons in #roles toggle ping/language roles |
| Tickets | Button in #support opens a private thread with staff; `/ticket close`, `/ticket add` |
| Automod | Deletes invite links, mass mentions, banned words; spam → timeout. Staff exempt. Logged to #mod-log |
| Logs | Joins/leaves (flags new accounts), edits, deletions → #server-log |
| Welcome | Greets new members in #welcome |
| Warnings | `/warn` escalates: timeout at 3, kick at 5 (configurable) |

Commands: `/ban /unban /kick /timeout /untimeout /warn /warnings /clearwarnings /purge /slowmode /lock /unlock /announce /userinfo /serverinfo /ping /ticket /server`. Visibility is limited per command with Discord's default member permissions (adjust in Server Settings → Integrations).

State (warnings, tickets, panel message ids) is a JSON file in `DATA_DIR` (default `./data`). Keep it between deploys.

## Hosting

Needs an always-on process (no web server). Any small VPS or container host works:

```sh
docker build -t marches-bot .
docker run -d --restart=unless-stopped --env-file .env -v marches-bot-data:/data marches-bot
```

## Dev

```sh
npm test          # plan/diff + automod unit tests
npm run typecheck
npm run dev       # restart on change
```
