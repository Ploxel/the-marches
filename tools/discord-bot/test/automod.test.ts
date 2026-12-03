import { describe, expect, it } from 'vitest';
import { SpamTracker, scanContent } from '../src/features/automod-rules';

const cfg = { blockInvites: true, maxMentions: 5, bannedWords: ['badword'], spam: { messages: 3, seconds: 5 } };

describe('scanContent', () => {
  it('catches invites', () => {
    expect(scanContent('join discord.gg/abc123', 0, cfg)?.kind).toBe('invite');
    expect(scanContent('https://discord.com/invite/xyz', 0, cfg)?.kind).toBe('invite');
    expect(scanContent('discord.com/channels/1/2', 0, cfg)).toBeNull();
  });
  it('catches mass mentions and banned words', () => {
    expect(scanContent('hi', 5, cfg)?.kind).toBe('mentions');
    expect(scanContent('hi', 4, cfg)).toBeNull();
    expect(scanContent('a BadWord here', 0, cfg)?.kind).toBe('banned-word');
  });
});

describe('SpamTracker', () => {
  it('trips after more than N messages inside the window', () => {
    const t = new SpamTracker(3, 5000);
    expect([0, 1000, 2000].map((ms) => t.hit('u', ms))).toEqual([false, false, false]);
    expect(t.hit('u', 3000)).toBe(true);
  });
  it('forgets old messages', () => {
    const t = new SpamTracker(3, 5000);
    [0, 1000, 2000].forEach((ms) => t.hit('u', ms));
    expect(t.hit('u', 9000)).toBe(false);
    t.sweep(20_000);
    expect(t.hit('u', 20_001)).toBe(false);
  });
});
