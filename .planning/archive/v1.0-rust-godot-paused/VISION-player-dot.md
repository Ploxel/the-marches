# Vision — The Player-Dot (core gameplay loop)

> Captured 2026-05-31 from a design conversation. This is the project's central
> gameplay vision. It spans many phases — pieces live across the combat (P4),
> economy (P5), and geopolitics/dynasty (P6) phases. Downstream phases should read
> this to stay aligned. NOT all of it is one phase.

## What the Player-Dot is

The **Player-Dot** is the character the player creates and lives as inside the world.
You start as an ordinary grown adult (not birth) — a **landless nobody** — in a single
cell, and build a life from there. Low-fantasy medieval. RPG, not MMO level-farming;
multi-skill, skill-by-use, inspired by Project Zomboid and D&D.

## Character creation (most important entry point)

- **Name** (uses the existing culture name-generation system).
- **Origin definition**: lineage, culture, inherited genetic traits. (No initial social
  status.) Determines: starting map location (cell), starting resources, faction alignment.
- Full RPG **character sheet** loosely based on D&D. **NPCs use only base attributes**
  (lighter system); the player character (PJ) uses the full/advanced system.

## Socioeconomic insertion

- The character finds a way to sustain itself: a trade/office/role in a settlement
  (productive / military / administrative) with daily obligations and income.
- OR becomes a free **adventurer** (D&D-style) — not bound to a fixed role; can do anything.

## Active gameplay loop

- Actions consume **time + stamina + health + capital**; each action grants **XP in
  specific skills** (skill-by-use). Primary stats modulate the XP multiplier (CHAR-04).
- Class = initial archetype template, not a rigid container — switchable via veterancy (CHAR-05).

## Permadeath + succession (anti power-block)

- A **vitality** meter (NOT HP) sets a maximum lifetime. Combat deaths and dangerous magic
  drain it.
- On death/retirement: status + properties transmit to a **successor** (if any), with some
  **inherited advantages**, continuing the cycle.
- Goal: prevent eternal power blocks via infinite heirs/characters → leave room for new people.

## Activity loops (all medieval-fantasy loops should be possible)

- **Land**: acquire by buying, inheriting, or usurping.
- **Build**: mills, forges, housing, infrastructure.
- **Trade/logistics**: trade routes, sell goods in markets, caravans.
- **Hunt**, **gather raw materials**, **craft** (transform resources).
- **Adventure/dungeons**.

## If landed → feudal/dynastic layer (CK3)

- Swear fealty to a lord; recruit vassals.
- Negotiate trade treaties; declare legitimate territorial disputes.
- Succession line; **strategic marriage** with NPC houses to unify territory; legitimate
  heirs; wardships to secure other houses' loyalty.

## Military — combat experienced AS the character

- **As a leader**: direct armies.
- **As a non-leader**: be a knight, or a peasant in the levy.
- The personal scale applies to **mass combat**: in a 500v500 battle, **NPCs use a very
  basic system**, while the **player character uses the advanced one**.

## Survival management

- Manage food, heal combat wounds, treat infectious diseases before they worsen.

## Tone

- A role-playing game with depth, NOT an MMORPG level grind. Several parallel skill tracks.
  Inspiration: Project Zomboid (skill-by-use, survival) + D&D (character sheet) — to a point.

## Roadmap implications (decision 2026-05-31)

- The current roadmap is **tech-risk-first** (determinism → network → streaming → 500v500
  combat → economy → politics). This vision is **experience-first**.
- DECISION: insert a **thin "Player-Dot Foundation"** phase BEFORE the combat wedge —
  scope limited to: **character creation + identity + map presence + base attribute sheet**.
  Defer the deep loops (economy/land/marriage/adventure/survival) to their existing later
  phases (P5/P6). Combat is then experienced "as your character."
