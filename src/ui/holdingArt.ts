// v0.4 settlement window art (after CK3's holding view): small kind and district
// icons, and a procedural illustration of the settlement by kind and level.
import type { BuildingId, HoldingKind } from "../sim/game/types";

const G = "#e2b04a";
const S = "#c9b48a";

const svg = (body: string, vb = "0 0 24 24") => `<svg viewBox="${vb}" aria-hidden="true">${body}</svg>`;

export const KIND_ICON: Record<HoldingKind, string> = {
  castle: svg(`<path d="M4 21V9h3V6h2v3h2V6h2v3h2V6h2v3h3v12H14v-5h-4v5z" fill="${S}"/><path d="M3 9h18" stroke="${G}" stroke-width="1.2"/>`),
  city: svg(`<path d="M2 21v-7l4-3 4 3v7zM10 21V10l4-4 4 4v11zM18 21v-6l2.5-2 2.5 2v6z" fill="${S}"/><path d="M14 6V2" stroke="${G}" stroke-width="1.3"/>`),
  temple: svg(`<path d="M5 21V12l7-5 7 5v9h-5v-5h-4v5z" fill="${S}"/><path d="M12 7V1.5M10 3.5h4" stroke="${G}" stroke-width="1.4"/>`),
};

export const EMPTY_ICON = svg(`<path d="M12 6v12M6 12h12" stroke="${S}" stroke-width="2" stroke-linecap="round"/>`);
export const LOCK_ICON = svg(`<rect x="6" y="11" width="12" height="9" rx="1.5" fill="none" stroke="${S}" stroke-width="1.5"/><path d="M8.5 11V8a3.5 3.5 0 017 0v3" fill="none" stroke="${S}" stroke-width="1.5"/>`);

export const DISTRICT_ICON: Record<BuildingId, string> = {
  farms: svg(`<path d="M2 20h20M3 17c3-2 6-2 9 0s6 2 9 0M3 13c3-2 6-2 9 0s6 2 9 0" stroke="${S}" stroke-width="1.4" fill="none"/><path d="M15 9l2-5 2 5z" fill="${G}"/>`),
  barracks: svg(`<path d="M4 20l7-16M20 20L13 4" stroke="${S}" stroke-width="1.6"/><path d="M10 4l1-2 1 2zM12 4l1-2 1 2z" fill="${G}"/><rect x="7" y="13" width="10" height="2" fill="${G}"/>`),
  walls: svg(`<path d="M2 21V10h3v2h3v-2h3v2h2v-2h3v2h3v-2h3v11z" fill="${S}"/><path d="M2 15h20M2 18h20M8 15v3M15 15v3M11 18v3" stroke="#2a231a" stroke-width="0.8"/>`),
  market: svg(`<path d="M3 9l2-5h14l2 5z" fill="${G}"/><path d="M4 9v11h16V9" fill="none" stroke="${S}" stroke-width="1.5"/><circle cx="12" cy="15" r="2.6" fill="none" stroke="${G}" stroke-width="1.4"/>`),
  stables: svg(`<path d="M6 20v-6l-2-3 3-1 3-4 5 1 3 3 1 4-2 1-1-2-3 1v6M9 20v-5" stroke="${S}" stroke-width="1.5" fill="none" stroke-linejoin="round"/><circle cx="16.5" cy="8" r="0.9" fill="${G}"/>`),
};

/** Procedural picture of the settlement: grows with its level, flies the owner's banner. */
export function holdingScene(kind: HoldingKind, level: number, banner: string, building = false, backdropOnly = false): string {
  const W = 150;
  const H = 104;
  let s = `<defs><linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3b4a5c"/><stop offset="1" stop-color="#a99a7a"/></linearGradient>
    <linearGradient id="hill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#5d6b3e"/><stop offset="1" stop-color="#36401f"/></linearGradient></defs>
    <rect width="${W}" height="${H}" fill="url(#sky)"/>
    <path d="M0 70 Q30 56 60 66 T120 60 T150 64 V${H} H0z" fill="#4a5634" opacity="0.7"/>
    <path d="M0 82 Q40 70 80 78 T150 74 V${H} H0z" fill="url(#hill)"/>`;
  const stone = "#b9ad93";
  const dark = "#6f6553";
  const flag = (x: number, y: number) => `<path d="M${x} ${y}v-12" stroke="#2a231a" stroke-width="1"/><path d="M${x} ${y - 12}h8l-2 3 2 3h-8z" fill="${banner}"/>`;
  const tower = (x: number, y: number, w: number, h: number) =>
    `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${stone}" stroke="${dark}" stroke-width="0.8"/>` +
    Array.from({ length: Math.max(2, Math.round(w / 4)) }, (_, i) => `<rect x="${x + (i * w) / Math.max(2, Math.round(w / 4)) }" y="${y - 3}" width="${w / Math.max(2, Math.round(w / 4)) / 1.6}" height="3" fill="${stone}"/>`).join("");
  if (backdropOnly) {
    // v0.5: the user's painted holding icon stands in front; only sky, hills and the works' scaffold here.
    if (building) s += `<path d="M128 82V40M120 82l8-42 8 42M122 60h12M124 50h8" stroke="#8a744c" stroke-width="1.4" fill="none"/>`;
    return `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid slice" aria-hidden="true">${s}</svg>`;
  }
  if (kind === "castle") {
    const cx = 75;
    if (level >= 3) s += `<rect x="${cx - 52}" y="56" width="104" height="24" fill="${stone}" stroke="${dark}" stroke-width="0.8"/>` + tower(cx - 58, 48, 12, 32) + tower(cx + 46, 48, 12, 32);
    else if (level === 2) s += `<rect x="${cx - 36}" y="62" width="72" height="18" fill="${stone}" stroke="${dark}" stroke-width="0.8"/>`;
    else s += `<path d="M${cx - 44} 82 Q${cx} 52 ${cx + 44} 82z" fill="#6b5a3a"/><path d="M${cx - 34} 66 v-6 M${cx - 24} 63 v-6 M${cx + 24} 63v-6 M${cx + 34} 66v-6" stroke="#8a744c" stroke-width="2"/>`;
    if (level >= 4) s += tower(cx - 30, 40, 11, 40) + tower(cx + 19, 40, 11, 40);
    const kh = 22 + level * 7;
    s += tower(cx - 11, 80 - kh, 22, kh) + `<rect x="${cx - 3}" y="${80 - 9}" width="6" height="9" fill="#2a231a"/><rect x="${cx - 2}" y="${80 - kh + 8}" width="4" height="5" fill="#2a231a"/>`;
    s += flag(cx + 2, 77 - kh);
  } else if (kind === "city") {
    const n = 4 + level * 3;
    for (let i = 0; i < n; i++) {
      const x = 14 + ((i * 37) % 122);
      const w = 9 + ((i * 5) % 6);
      const h = 9 + ((i * 7) % 8) + level;
      const y = 80 - h + (i % 3) * 2;
      s += `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${i % 2 ? "#cdbb98" : "#bfa982"}" stroke="${dark}" stroke-width="0.6"/><path d="M${x - 1} ${y}l${w / 2 + 1} -${w / 2}l${w / 2 + 1} ${w / 2}z" fill="${i % 3 ? "#8d4a32" : "#6e3c2a"}"/>`;
    }
    if (level >= 3) s += `<rect x="4" y="74" width="142" height="8" fill="${stone}" stroke="${dark}" stroke-width="0.6"/>` + tower(4, 64, 9, 18) + tower(137, 64, 9, 18);
    const sp = 30 + level * 6;
    s += `<rect x="70" y="${80 - sp + 14}" width="12" height="${sp - 14}" fill="#d2c3a2" stroke="${dark}" stroke-width="0.6"/><path d="M69 ${80 - sp + 14}l7 -14l7 14z" fill="#5b5e6b"/>`;
    s += flag(76, 80 - sp);
  } else {
    if (level >= 3) s += `<rect x="22" y="62" width="106" height="20" fill="none" stroke="${stone}" stroke-width="3"/><rect x="92" y="56" width="30" height="18" fill="#c8bb9c" stroke="${dark}" stroke-width="0.6"/>`;
    const len = 34 + level * 8;
    s += `<rect x="${75 - len / 2}" y="58" width="${len}" height="22" fill="#d6c9a8" stroke="${dark}" stroke-width="0.8"/><path d="M${75 - len / 2 - 2} 58l${len / 2 + 2} -12l${len / 2 + 2} 12z" fill="#5b5e6b"/>`;
    for (let i = 0; i < Math.floor(len / 9); i++) s += `<path d="M${75 - len / 2 + 5 + i * 9} 74v-8a2 2 0 014 0v8z" fill="#3a3326"/>`;
    const th = 26 + level * 7;
    s += `<rect x="${75 - len / 2 - 10}" y="${80 - th}" width="12" height="${th}" fill="#d6c9a8" stroke="${dark}" stroke-width="0.8"/><path d="M${75 - len / 2 - 11} ${80 - th}l7 -12l7 12z" fill="#5b5e6b"/>`;
    s += `<path d="M${75 - len / 2 - 4} ${80 - th - 12}v-8M${75 - len / 2 - 7} ${80 - th - 17}h6" stroke="${G}" stroke-width="1.4"/>`;
    s += flag(75 + len / 2 - 6, 58);
  }
  if (building) s += `<path d="M118 82V40M110 82l8-42 8 42M112 60h12M114 50h8" stroke="#8a744c" stroke-width="1.4" fill="none"/>`;
  return `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid slice" aria-hidden="true">${s}</svg>`;
}
