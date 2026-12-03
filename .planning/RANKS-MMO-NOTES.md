# Ranks, vassals and the MMO — design notes

Captured 2026-12-02 from the user's direction. Open questions at the end are
answered in later sessions and moved up into "Decided".

## Decided

- **Play at any rank (single player):** count inside a duchy, duke inside a
  kingdom, king inside an empire, or emperor. Rank = highest title held.
- **Where it lives:** the "Kingdoms" scenario (fixed kingdoms with a ready-made
  hierarchy of dukes and counts). The current sandbox scenario keeps everyone
  independent at start, so hierarchy there matters less.
- **Vassal gameplay belongs with Kingdoms:** obligations to the liege, wars
  between vassals, independence wars, titles granted and revoked.
- **Map:** vassal realms must be visible when zooming in — their borders (and
  duchies, counties) inside the liege's realm.
- **Empire tier** joins county / duchy / kingdom.
- **MMO is not "play a realm":** most MMO players are not rulers. Ruling a
  realm is an unlockable mode that very few players will have. MMO play is more
  direct: the player runs things hands-on (a character and what it holds).
- **Rendering in the MMO:** one pixel per person. A million pixels is cheap with
  minimal graphics, levels of detail and unrendered zones; graphics are not the
  bottleneck.
- **Names (decided 2026-12-02):** the world (planet) is **Astrenne**; this continent
  is **Sundermark** (sundered by the Starfall: hence its many islands). The game is
  *The Marches*. The data folder keeps the id `avantrere`.
- **Icons:** more icons will come from the user later; use placeholders until then.

## MMO — decided (2026-12-02)

1. **One character per player.** It moves on the map. No territory and no
   followers at the start; followers can come later. A player can earn a house
   in a town, then land. With land the player becomes a lord (count or duke),
   under whichever king they serve.
2. **King mode is earned in the world:** by inheritance, conquest or an election
   among players. It is community effort: in practice a clan (organised on
   Discord, forums…) gets landholders to the point where the admins give one of
   them king mode. Free; nothing is bought.
3. **Counts and dukes don't need king mode.** They raise armies and develop
   their land. Even landless players with their own shop have things to do, so
   there are many play modes.
4. **Realms with no human king are run by the AI**, and players can be their
   subjects and vassals. The AI should learn from Crusader Kings 3 (the user
   will give access to the CK3 game files to study its logic). AI realms keep
   acting in the world. A **GM mode** lets the admins steer wars and their
   course, for continuity of the story and to avoid mass chaos.
5. **People as dots.** The population is aggregated; each person is a dot. Click
   a dot to get a procedurally generated generic person, a persistent NPC (a
   shopkeeper, a bartender), or a player. Jobless villagers cost almost
   nothing (home → work → home). Important NPCs are detailed and do cost server
   time. Possibly simulate a job and a small family per person, not hunger.
6. **Time:** one game day = 6 real hours (4 h day, 2 h night), so 4 game days
   per real day. A game year (365 days) ≈ 91 real days, about 3 months; a
   season ≈ 23 real days; 4 game years per real year.
7. **Death:** permadeath with succession (as in the archived VISION-player-dot:
   a vitality budget). Each character has a total lifetime; every death and
   respawn spends from it, so dying little makes a character last longer. When
   it runs out you play your heir; with no heir you create a new character.
8. **One world** for everyone (a true MMORPG). Player count per world: as many
   as the low graphics demand allows.
9. **PvP** is fairly free outside towns during declared wars; inside towns by
   duel. PvP is not the main draw: beast hunting, adventures and dungeons are.
   Players may **hide their name** so others can't tell a player from an NPC
   (optional).
10. **Caravans are automatic** between towns. A player can make a business of
    escorting or raiding them. Trade is simulated (a spreadsheet, in effect);
    nobody hauls goods by hand.
11. **New character:** choose race, gender, profession (classes, each making
    sense where it spawns), and the kingdom or situation to start in.
12. **Clans** can become dynasties, or stay guilds: adventuring clubs,
    goldsmiths, and so on.
13. **Single-player stays** as its own mode: the conquest/strategy game (this
    one). The MMORPG is separate.
14. **Business model:** ideally a one-time purchase; free at first until there
    are players. King mode is never sold.

## Single player — next work (agreed order)

1. Empire title tier (rank = highest title). The multi-human sim refactor waits
   until the empire work is done.
2. Vassal realms on the map, CK3 style: top liege colour from afar, each
   vassal's own colour and border when zoomed in, then duchies and counties.
3. General settings.
4. Then food and resources together.

## More MMO direction (2026-12-02)

- **People as dots, up close too:** every person — players included — is a
  pixelated circle of their own colour with a minimal skin. Clicking opens their
  sheet: a player's avatar in the clothes they wear; a generic settler gets a
  generic picture and description. Maybe a little more detail very close up, but
  minimalist so millions of dots can be on screen.
- **Hidden names:** a player can hide their name; clan members and friends still
  see it. Some classes (bounty hunters…) are better at identifying hidden
  players. Purpose: a count can walk the streets without being recognised.
- **Lifespan:** humans ~90–100+ years (random); magic can add up to ~20 years
  (cap ~120) at a high gold cost. Other races differ greatly (elves 300–400+).
  Ageing spends the hourglass as well as dying.
- **Levels:** by class, D&D-like in spirit but realistic: levels don't pile on HP.
  Limits on killing new players (rank, zone, reputation).
- **Debug mode** in Settings now; removed before release.
- Festivals tied to real weeks; island continent → ships and sea trade matter early.

## Platform (decided 2026-12-02)

- **Single player first**, in the browser (this TS prototype): the conquest game.
- **Multiplayer comes with the Steam release**, as a desktop game — not in the
  browser. Anti-cheat and server authority belong to that build.
- **Server: Rust. Client: Godot** (decided 2026-12-03, reverses the 2026-12-02
  "Godot ruled out"). The Godot client is built on the **current v2.0 design**
  (cell grid, rules and UI validated in this TS prototype), **not** the paused
  v1.0 design (Voronoi, macro/micro zoom, `client-gdext/` at tag
  `v1.0-rust-godot`). Port validated rules, not v1.0 code.
- In-game wording: the map's smallest unit is a **cell** (was "casilla").
