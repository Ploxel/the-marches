// Okabe-Ito colorblind-safe palette, locked in 01-UI-SPEC.md's Game World
// Palette table. Index 0 = player realm; indices 1-4 = AI realms 1-4. This
// phase only instantiates player + 3 AI (indices 0-3) — index 4 is kept in
// the array in case a 4th AI realm is ever added (AI-01's 2-4 range), not
// dropped just because this phase doesn't use it.
export const REALM_COLORS: number[] = [
  0x0072b2, // Player — blue
  0xd55e00, // AI Realm 1 — vermillion/orange-red
  0xcc79a7, // AI Realm 2 — reddish purple
  0x009e73, // AI Realm 3 — bluish green
  0xe69f00, // AI Realm 4 — amber/orange (unused this phase)
];

export const NEUTRAL_COLOR = 0xb0b0b0;
