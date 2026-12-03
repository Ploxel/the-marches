import { generalCommands } from './general';
import { moderationCommands } from './moderation';
import type { Command } from './types';

export const commands: Command[] = [...generalCommands, ...moderationCommands];
export const commandMap = new Map(commands.map((c) => [c.data.name, c]));
