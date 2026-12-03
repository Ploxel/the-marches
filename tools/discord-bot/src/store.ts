import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { env } from './env';

export interface Warning { id: number; reason: string; by: string; at: string }
export interface Ticket { threadId: string; userId: string; number: number; openedAt: string; closedAt?: string }
interface Data {
  warnings: Record<string, Warning[]>;
  nextWarningId: number;
  managedMessages: Record<string, { channelId: string; messageId: string }>;
  tickets: Record<string, Ticket>;
  nextTicket: number;
}

const empty = (): Data => ({ warnings: {}, nextWarningId: 1, managedMessages: {}, tickets: {}, nextTicket: 1 });
const file = () => join(env.dataDir, 'store.json');
let data: Data | null = null;

function load(): Data {
  if (data) return data;
  try { data = { ...empty(), ...JSON.parse(readFileSync(file(), 'utf8')) as Partial<Data> }; }
  catch { data = empty(); }
  return data;
}

/** Synchronous atomic write; the bot is single-process and writes are rare. */
function save(): void {
  mkdirSync(env.dataDir, { recursive: true });
  const tmp = `${file()}.tmp`;
  writeFileSync(tmp, JSON.stringify(load(), null, 2));
  renameSync(tmp, file());
}

export const store = {
  warnings(userId: string): Warning[] { return load().warnings[userId] ?? []; },
  addWarning(userId: string, reason: string, by: string): Warning[] {
    const d = load();
    const list = (d.warnings[userId] ??= []);
    list.push({ id: d.nextWarningId++, reason, by, at: new Date().toISOString() });
    save();
    return list;
  },
  clearWarnings(userId: string): number {
    const n = this.warnings(userId).length;
    delete load().warnings[userId];
    save();
    return n;
  },
  managedMessage(key: string) { return load().managedMessages[key]; },
  setManagedMessage(key: string, channelId: string, messageId: string) {
    load().managedMessages[key] = { channelId, messageId };
    save();
  },
  openTicketOf(userId: string): Ticket | undefined {
    return Object.values(load().tickets).find((t) => t.userId === userId && !t.closedAt);
  },
  ticket(threadId: string): Ticket | undefined { return load().tickets[threadId]; },
  nextTicketNumber(): number { const d = load(); const n = d.nextTicket++; save(); return n; },
  addTicket(t: Ticket) { load().tickets[t.threadId] = t; save(); },
  closeTicket(threadId: string) {
    const t = load().tickets[threadId];
    if (t) { t.closedAt = new Date().toISOString(); save(); }
  },
};
