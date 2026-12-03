/** Runtime behaviour. Names refer to roles/channels in config/layout.ts. */
export const botConfig = {
  roles: {
    /** Granted by the Verify button in #rules; unlocks the server. */
    member: 'Vassal',
    /** Can use moderation commands, see tickets and logs. */
    staff: ['Crown', 'Steward'],
  },
  channels: {
    welcome: 'welcome',
    rules: 'rules',
    modLog: 'mod-log',
    serverLog: 'server-log',
  },
  /** Opt-in roles shown as buttons in the #roles panel (max 25). */
  selfRoles: [
    { role: 'Devlog Pings', emoji: '📜', label: 'Devlog pings' },
    { role: 'Playtest Pings', emoji: '⚔️', label: 'Playtest calls' },
    { role: 'Español', emoji: '🇪🇸', label: 'Español' },
    { role: 'English', emoji: '🇬🇧', label: 'English' },
  ],
  welcome: {
    enabled: true,
  },
  automod: {
    enabled: true,
    blockInvites: true,
    /** user + role mentions in one message */
    maxMentions: 5,
    /** more than `messages` in `seconds` = spam */
    spam: { messages: 6, seconds: 8 },
    timeoutMinutes: 10,
    /** lower-case substrings */
    bannedWords: [] as string[],
  },
  warnings: {
    /** at this many warnings the user is timed out */
    timeoutAt: 3,
    timeoutMinutes: 60,
    /** at this many the user is kicked (0 = never) */
    kickAt: 5,
  },
} as const;

export type BotConfig = typeof botConfig;
