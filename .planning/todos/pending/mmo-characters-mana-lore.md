---
type: todo
created: 2026-11-30
source: user design intent (UI review)
area: design
suggested_phase: later (multiplayer / races)
---

# Seeds for later

- **MMO mode**: players are dots on the map with their name above; click → character sheet with their own portrait.
  Single player stays "be the ruler"; the two modes will differ a lot.
- **Mana**: a resource to design in the future (placeholder in the top bar).
- **Lore**: own lore and a kingdom-creation story once races and cultures change the game.
- **Economy**: based on gold points, closer to Victoria 3 (budget, weekly flows), with CK3's look.

## Units by culture and race; mythic beasts (user, 2026-11-30)
- Culture and race will define most units. `src/sim/game/unitCatalog.ts` holds a long catalogue
  (humans by culture, elves, dwarves, orcs, goblins, halflings, giantkin, beastfolk, beasts, magic),
  nearly all `active: false` placeholders until cultures/races exist.
- **Mythic beasts roam the map on their own** (an elder dragon nobody owns, trolls, krakens…):
  `MYTHIC_BEASTS` in the same file — lairs by biome, roaming range, strength, behaviour, reward.
  Next step: lairs placed at world creation and beasts as independent map entities (hunt quests, raids).
- **The world must feel huge; expansion very slow even late game.** Map today: 7,600 × 4,250 km
  (4 km per tile); foot armies cross it east to west in about a year. If the world is to be a whole
  planet, the scale (km per tile) is an open decision for the user.

## Direction: a planet of fixed kingdoms, roleplay over .io expansion (user, 2026-12-01)
- **More maps / a bigger one**: this continent is one part of the whole planet; the world will be expandable
  (more continents, or the current one at a larger scale).
- **Many more kingdoms fixed in advance** (hand-placed, with their own lore), instead of a few crowns racing to
  fill empty land. The focus moves from .io-style expansion to **roleplay between kingdoms** (diplomacy,
  dynasties, intrigue, trade, wars with weight).
- **Each race plays differently**, and that carries into multiplayer (race-specific mechanics, not only units).
- Consequences for design: settling empty land stays slow and secondary; the sim should reward running a realm
  well (towns, worked land, food, trade) and dealing with neighbours. Map tooling must support importing more
  Azgaar maps (or tiles of one planet) and placing realms by hand.
