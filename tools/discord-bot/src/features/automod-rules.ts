/** Pure automod checks (no discord.js), unit-tested. */
export interface AutomodConfig {
  blockInvites: boolean;
  maxMentions: number;
  bannedWords: readonly string[];
  spam: { messages: number; seconds: number };
}

export type Violation =
  | { kind: 'invite' }
  | { kind: 'mentions'; count: number }
  | { kind: 'banned-word'; word: string }
  | { kind: 'spam' };

const INVITE = /(discord(?:app)?\.com\/invite|discord\.gg|dsc\.gg)\/[\w-]+/i;

export function scanContent(content: string, mentionCount: number, cfg: AutomodConfig): Violation | null {
  if (cfg.blockInvites && INVITE.test(content)) return { kind: 'invite' };
  if (cfg.maxMentions > 0 && mentionCount >= cfg.maxMentions) return { kind: 'mentions', count: mentionCount };
  const lower = content.toLowerCase();
  const word = cfg.bannedWords.find((w) => w && lower.includes(w.toLowerCase()));
  if (word) return { kind: 'banned-word', word };
  return null;
}

/** Sliding-window message rate per user. */
export class SpamTracker {
  private readonly hits = new Map<string, number[]>();
  constructor(private readonly limit: number, private readonly windowMs: number) {}

  /** Records a message; true when the user exceeded `limit` messages within the window. */
  hit(userId: string, now = Date.now()): boolean {
    const list = (this.hits.get(userId) ?? []).filter((t) => now - t < this.windowMs);
    list.push(now);
    this.hits.set(userId, list);
    if (list.length > this.limit) { this.hits.delete(userId); return true; }
    return false;
  }

  /** Drop idle users so the map doesn't grow forever. */
  sweep(now = Date.now()): void {
    for (const [id, list] of this.hits) if (list.every((t) => now - t >= this.windowMs)) this.hits.delete(id);
  }
}

export function describeViolation(v: Violation): string {
  switch (v.kind) {
    case 'invite': return 'Invite link';
    case 'mentions': return `Mass mention (${v.count})`;
    case 'banned-word': return 'Banned word';
    case 'spam': return 'Message spam';
  }
}
