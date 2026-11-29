---
phase: 02-provinces-and-vassals
status: first-pass-complete
date: 2026-11-29
---

# Phase 2 (slice 1) Summary — Provinces and vassals

Implements D-63..D-69 (see 02-CONTEXT.md).

- **Duchies (`src/sim/game/duchies.ts`):**
  - Counties are grouped into duchies per match (~270 on Avantrere), each named "Duchy of X".
  - Holding half of a duchy lets a realm create its title for 150 gold: +10 % tax there and +1 domain limit.
  - The title gives a *duchy claim* casus belli.
  - Titles lapse when the holder's realm holds none of the duchy.
- **Vassals (`src/sim/game/vassals.ts` + diplomacy, economy and armies):**
  - `Realm.liege` and an obligation level (Low / Normal / High: 10/20/30 % tax, 15/30/45 % levies).
  - Vassals pay tribute and lend levies.
  - They inherit their liege's side in every war and share military access.
  - They count toward the liege's dominance victory and leaderboard.
  - Outsiders must declare war on the top liege.
- **Ways to gain vassals:**
  - Winning a subjugation war makes the minor a vassal (no more annexing it).
  - Offer vassalage: accepted when opinion + 20·log₂(strength ratio) ≥ 45.
  - Grant a county to a knight, who then rules it as a new vassal realm.
  - Absorb a loyal vassal after 10 years, for 60 gold per county.
- **Contract and consequences:**
  - Opinion factors: obligations, the liege's might, years of service, tyranny or gratitude.
  - Revoking a county causes −40 tyranny with every vassal (−20 extra for the victim), decaying over 10 years.
  - Raising obligations costs opinion.
  - Vassals below −25 opinion may start an independence war. If they win they are free; if they lose they are seized.
- **AI:**
  - Kingdoms create titles, prefer duchy claims, and offer vassalage to weak minors (half the time instead of war).
  - They absorb loyal old vassals and grant far land when over the domain limit.
  - Unhappy vassals revolt.
- **Map:**
  - Vassal land wears its liege's colour, with its own colour on the inner band.
  - Border lines in four tiers: realm, then vassal (medium), duchy (faint brown, from mid zoom), county.
  - Realm names and hover highlight cover the whole realm.
- **UI:**
  - County panel: the duchy with its holder and a *Create title* button; *Grant to a knight*; *Revoke* on your vassal's land.
  - Realm panel: vassals listed, *Offer vassalage* with the willingness score, and a vassal contract section (tribute, levies, service years, obligation buttons, Absorb).
  - Diplomacy panel: your vassals with tribute, and your titles.
  - Leaderboard counts realm plus vassals; the hover card shows "Vassal of X".

## Verification
- 41/41 tests, including 8 new vassal and duchy tests:
  - duchy partition;
  - title creation and its tax;
  - fealty with tribute, levies and access;
  - vassals on the liege's side;
  - subjugation leads to vassalage;
  - grant and revoke with tyranny;
  - revolt and its defeat;
  - absorption.
- AI over 6 years (seed 13): 8 vassals and 13 duchy titles; fewer wars, because minors now swear fealty.
- Browser checks:
  - AI vassals appear in the event feed.
  - The county panel shows the duchy and the grant buttons.
  - Granting a county to a knight created the vassal live.

## Known gaps / next
- A granted vassal's colour is only slightly tinted from its liege's, so it is hard to tell apart.
- The population of a freshly granted county reads 0 until the next population refresh.
- "Swears fealty" events for AI kingdoms crowd the feed; they should be limited to the player's realm.
- Next Phase 2 slice: manual fief construction (AoE-style city layout).
