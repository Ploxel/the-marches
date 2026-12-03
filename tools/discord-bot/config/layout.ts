/**
 * The Discord server as code. `npm run layout -- plan` shows the diff against the live
 * server, `npm run layout -- apply` makes it so. Existing roles/channels are matched by
 * name and edited in place (history kept). Nothing is deleted unless you pass --prune.
 *
 * Permission model: @everyone sees only "The Gate". The member role (Vassal, granted by
 * the Verify button) has the base permissions; private categories deny @everyone and
 * allow specific roles.
 */
import { defineLayout, type OverwriteSpec, type PermName } from '../src/layout/types';

const READ_ONLY: OverwriteSpec = {
  allow: ['ViewChannel', 'ReadMessageHistory'],
  deny: ['SendMessages', 'SendMessagesInThreads', 'CreatePublicThreads', 'CreatePrivateThreads', 'AddReactions'],
};
const HIDDEN: OverwriteSpec = { deny: ['ViewChannel'] };
const CAN_VIEW: OverwriteSpec = { allow: ['ViewChannel'] };
const CAN_POST: OverwriteSpec = { allow: ['ViewChannel', 'SendMessages', 'AddReactions', 'CreatePublicThreads', 'SendMessagesInThreads'] };

const MEMBER: PermName[] = [
  'ViewChannel', 'SendMessages', 'SendMessagesInThreads', 'CreatePublicThreads', 'ReadMessageHistory',
  'AddReactions', 'EmbedLinks', 'AttachFiles', 'UseExternalEmojis', 'UseExternalStickers',
  'UseApplicationCommands', 'ChangeNickname', 'Connect', 'Speak', 'Stream', 'UseVAD',
  'UseEmbeddedActivities', 'SendVoiceMessages', 'SendPolls',
];

export default defineLayout({
  everyone: { permissions: ['ReadMessageHistory', 'UseApplicationCommands'] },

  roles: [
    { name: 'Crown', color: '#c9a227', hoist: true, permissions: ['Administrator'] },
    {
      name: 'Steward', color: '#8e2c2c', hoist: true,
      permissions: [
        ...MEMBER, 'KickMembers', 'BanMembers', 'ModerateMembers', 'ManageMessages', 'ManageThreads',
        'ManageNicknames', 'ViewAuditLog', 'MoveMembers', 'MuteMembers', 'DeafenMembers',
        'MentionEveryone', 'ManageEvents', 'CreatePrivateThreads',
      ],
    },
    { name: 'Herald', color: '#3a6ea5', hoist: true, permissions: [...MEMBER, 'MentionEveryone', 'ManageEvents'] },
    { name: 'Developer', color: '#5b8c5a', hoist: true, permissions: MEMBER },
    { name: 'Playtester', color: '#a0522d', hoist: true, permissions: MEMBER },
    { name: 'Vassal', color: '#9aa0a6', permissions: MEMBER },
    { name: 'Devlog Pings', permissions: [] },
    { name: 'Playtest Pings', permissions: [] },
    { name: 'Español', permissions: [] },
    { name: 'English', permissions: [] },
  ],

  categories: [
    {
      name: 'The Gate',
      overwrites: { '@everyone': READ_ONLY, Steward: CAN_POST, Herald: CAN_POST },
      channels: [
        { name: 'welcome', topic: 'Start here.', messages: ['welcome'] },
        { name: 'rules', topic: 'Read and swear fealty to enter.', messages: ['rules'] },
        { name: 'announcements', type: 'announcement', topic: 'Official news about The Marches.' },
        // members only
        { name: 'roles', topic: 'Pick your pings and language.', messages: ['roles-panel'], overwrites: { '@everyone': HIDDEN, Vassal: READ_ONLY } },
      ],
    },
    {
      name: 'The Marches',
      channels: [
        { name: 'great-hall', topic: 'General talk about The Marches.' },
        { name: 'tavern', topic: 'Off-topic. Mind your manners.' },
        { name: 'screenshots', topic: 'Show your fiefs, battles and maps.', slowmode: 10 },
        { name: 'lore', topic: 'The world, its realms and dynasties.' },
        { name: 'ideas', type: 'forum', topic: 'One post per idea. Search before posting.' },
      ],
    },
    {
      name: 'Development',
      channels: [
        { name: 'devlog', type: 'announcement', topic: 'What changed and why.', overwrites: { Vassal: READ_ONLY, Developer: CAN_POST, Herald: CAN_POST } },
        { name: 'roadmap', topic: 'Where the project is heading.', overwrites: { Vassal: READ_ONLY, Developer: CAN_POST } },
        { name: 'feedback', type: 'forum', topic: 'Feedback on builds and design.' },
        { name: 'bug-reports', type: 'forum', topic: 'One post per bug: steps, expected, actual, build/browser.' },
      ],
    },
    {
      name: 'Playtest',
      overwrites: { '@everyone': HIDDEN, Playtester: CAN_VIEW, Developer: CAN_VIEW, Steward: CAN_VIEW },
      channels: [
        { name: 'playtest-chat', topic: 'Playtesters only. Builds and findings stay here.' },
        { name: 'playtest-bugs', type: 'forum', topic: 'Bugs found in playtest builds.' },
        { name: 'Playtest Voice', type: 'voice' },
      ],
    },
    {
      name: 'Voice',
      channels: [
        { name: 'Great Hall', type: 'voice' },
        { name: 'War Council', type: 'voice', userLimit: 10 },
        { name: 'Tavern', type: 'voice' },
      ],
    },
    {
      name: 'Support',
      channels: [
        // tickets open as private threads here
        { name: 'support', topic: 'Open a private ticket with the Stewards.', messages: ['ticket-panel'], overwrites: { Vassal: { ...READ_ONLY, allow: ['ViewChannel', 'ReadMessageHistory', 'SendMessagesInThreads'] } } },
      ],
    },
    {
      name: 'Staff',
      overwrites: { '@everyone': HIDDEN, Steward: CAN_VIEW },
      channels: [
        { name: 'staff-chat' },
        { name: 'mod-log', topic: 'Moderation actions (bot).' },
        { name: 'server-log', topic: 'Joins, leaves, edits, deletions (bot).' },
      ],
    },
  ],
});
