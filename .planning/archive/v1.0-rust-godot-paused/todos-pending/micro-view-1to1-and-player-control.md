# Backlog: Micro-view 1:1 cell fidelity + player control in micro

Captured 2026-06-03 during 03.1-04 UAT. NOT phase-03.1 scope (03.1 is player-dot
foundation only). Recorded here so it is not lost; route to the right phase when ready.

## Item A — Micro-view = 1:1 recreation of the cell's real dimensions

**User request:** when zooming into a cell, the Micro-view should be a faithful 1:1
recreation of *that specific cell's* actual dimensions/geometry (the Voronoi polygon's
real size), not a generic/placeholder terrain patch.

**Where this belongs:** primarily **Phase 3 — Open-World Streaming Infrastructure**
(already marked complete). Phase 3's goal is literally "camera zoom from Macro chit map
to Micro 1:1 physical view ... without pop-in," with floating origin guaranteeing a unit
walking 1 m moves visually 1 m (success criteria #1, #2), and plan 03-04 built the
"MicroView scene (terrain mesh + HUD)". So the *infrastructure* (transition, floating
origin, RegionManifest bake) exists. What the user is asking for — the micro-view honoring
the EXACT per-cell Voronoi dimensions/terrain — is most likely a **refinement/gap of
Phase 3** (the MicroView may currently render a generic patch rather than the precise
cell polygon extent). Deepened further in **Phase 4** when the tactical sub-map needs
exact geometry for 500v500 combat (parry2d colliders, terrain mesh).

**Suggested route:** verify what 03-04's MicroView actually renders today (per-cell exact
vs placeholder). If it's placeholder, open a Phase-3 follow-up / gap plan to make the
MicroView bake the selected cell's true polygon dimensions + terrain. Decide whether to do
it as a P3 refinement now or fold into P4 tactical sub-map.

## Item B — Player dot not visible / not controllable in Micro-view

**Observed:** the created Player-Dot appears and is correct in Macro-view, but on zoom into
Micro-view it does not appear and cannot be controlled. User said "imagino que para más
adelante" — correct.

**Where this belongs:** **Phase 4 — Tactical Scale (Macro↔Micro Combat Wedge)** and the
later character loops. Phase 03.1 is explicitly FOUNDATION ONLY (ROADMAP scope guard:
"The full Player-Dot life-sim spans P4 combat-as-character CHAR-04/05, P5 economy/land,
P6 dynasty/offline-AI"). Rendering + controlling the player entity inside the micro
tactical space (movement, then combat) is P4 (CHAR-04/05, CLIENT-03/04/05/07/08).

**Suggested route:** Phase 4. No action in 03.1.

## Related still-open 03.1 questions (tracked in 03.1-GAP-uat-round2.md)
- R2-1 attribute point-distribution UI — scope decision (03.1 vs later).
- R2-2 skills UI — scope decision (03.1 vs derived/later).
- R2-1/R2-2 may themselves be partially P4 (full character system) — decide when revisiting.
