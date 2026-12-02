// v0.5 music: playlists by mood — the menu theme, peace, war and defeat — with a slow
// crossfade when the mood changes (the user's tracks, re-encoded to AAC (audio-only .mp4) in public/audio/).
type Mood = "menu" | "peace" | "war" | "defeat" | "silent";

const BASE = `${import.meta.env.BASE_URL}audio/`;
const PLAYLISTS: Record<Exclude<Mood, "silent">, string[]> = {
  menu: ["menu-theme.mp4"],
  peace: ["peace-kingdom-at-rest.mp4", "peace-beyond-the-village.mp4", "peace-golden-fields.mp4", "peace-above-the-mountain.mp4"],
  war: ["war-last-stance.mp4", "war-kings-levy.mp4", "war-last-march.mp4", "war-burning-chamber.mp4", "war-blackmoor.mp4"],
  defeat: ["defeat-end-of-an-era.mp4"],
};
let VOLUME = 0.55;
const FADE_MS = 2500;

const audio = new Audio();
let mood: Mood = "silent";
let enabled = true;
let unlocked = false; // browsers allow sound only after a click
let order: string[] = [];
let fade: number | undefined;

function shuffle(list: string[]): string[] {
  const a = list.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
}

function fadeTo(target: number, then?: () => void): void {
  clearInterval(fade);
  const start = audio.volume;
  const t0 = performance.now();
  fade = window.setInterval(() => {
    const k = Math.min(1, (performance.now() - t0) / FADE_MS);
    audio.volume = start + (target - start) * k;
    if (k >= 1) {
      clearInterval(fade);
      then?.();
    }
  }, 50);
}

function playNext(): void {
  if (!enabled || !unlocked || mood === "silent") return;
  if (!order.length) order = shuffle(PLAYLISTS[mood]);
  const track = order.shift()!;
  audio.src = BASE + track;
  audio.loop = mood === "menu" || mood === "defeat";
  audio.volume = 0;
  audio.play().then(() => fadeTo(VOLUME)).catch(() => undefined);
}

audio.addEventListener("ended", () => playNext());

/** Switch the mood: fades out the current track and starts the new playlist (no-op if unchanged). */
export function setMood(next: Mood): void {
  if (next === mood) return;
  mood = next;
  order = [];
  if (!enabled || !unlocked) return;
  if (audio.src && !audio.paused) fadeTo(0, playNext);
  else playNext();
}

/** First user gesture: sound may now start. */
export function unlockMusic(): void {
  if (unlocked) return;
  unlocked = true;
  playNext();
}

export function setMusicEnabled(on: boolean): void {
  if (on === enabled) return;
  enabled = on;
  if (!on) {
    clearInterval(fade);
    audio.pause();
  } else {
    order = [];
    playNext();
  }
}
export const musicEnabled = () => enabled;
/** 0..1; applies to the playing track at once. */
export function setMusicVolume(v: number): void {
  VOLUME = Math.max(0, Math.min(1, v));
  if (!audio.paused) audio.volume = VOLUME;
}
