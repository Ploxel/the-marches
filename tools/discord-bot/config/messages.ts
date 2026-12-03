/**
 * Messages the bot keeps posted and up to date (one per key), referenced from
 * `messages: [...]` on a channel in layout.ts. `{#channel-name}` becomes a channel link. Edit here, then `/server sync-messages`
 * or `npm run layout -- apply`. The existing message is edited in place.
 */
export interface EmbedSpec {
  title?: string;
  description: string;
  /** '#rrggbb' */
  color?: string;
  fields?: { name: string; value: string; inline?: boolean }[];
  footer?: string;
  image?: string;
}
export interface MessageSpec {
  content?: string;
  embeds: EmbedSpec[];
  /** interactive panel attached under the message */
  panel?: 'verify' | 'roles' | 'ticket';
}

const GOLD = '#c9a227';

export const messages: Record<string, MessageSpec> = {
  welcome: {
    embeds: [{
      title: 'Welcome to The Marches',
      color: GOLD,
      description: [
        'A persistent feudal world where every fief, contract and battle has weight because it persists.',
        '',
        '1. Read {#rules} and press **Swear fealty** to unlock the server.',
        '2. Pick your pings and language in {#roles}.',
        '3. Follow development in {#devlog}.',
      ].join('\n'),
    }],
  },
  rules: {
    panel: 'verify',
    embeds: [{
      title: 'Rules of the Realm',
      color: GOLD,
      description: 'Breaking these gets a warning, a timeout, a kick or a ban, at the Stewards\' discretion.',
      fields: [
        { name: '1. Respect people', value: 'Fight over fiefs in game, not with people here. No harassment, slurs or hate.' },
        { name: '2. No spam or self-promotion', value: 'No invite links, ads or mass mentions. Share your own stuff only where it fits.' },
        { name: '3. Keep channels on topic', value: 'Bugs go to the bug forum, ideas to the ideas forum.' },
        { name: '4. No NSFW or illegal content', value: 'Adult themes in the setting are not a pass for explicit content.' },
        { name: '5. No cheating, exploits or leaks', value: 'Report exploits privately with a ticket. Playtest builds stay private.' },
        { name: '6. Stewards have the last word', value: 'Disagree with a decision? Open a ticket, don\'t argue in public.' },
      ],
      footer: 'Press the button below to accept the rules and enter.',
    }],
  },
  'roles-panel': {
    panel: 'roles',
    embeds: [{
      title: 'Choose your banners',
      color: GOLD,
      description: 'Press a button to take or drop a role.',
    }],
  },
  'ticket-panel': {
    panel: 'ticket',
    embeds: [{
      title: 'Petition the Stewards',
      color: GOLD,
      description: 'Need help, want to report someone or an exploit? Open a private ticket. Only you and staff can see it.',
    }],
  },
};
