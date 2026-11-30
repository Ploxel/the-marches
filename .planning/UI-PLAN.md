# UI plan (web prototype, v0.3+)

Decided 2026-11-30 with the user. A menu-driven game: most play happens in windows, not on the map.
Layout after Victoria 3 (top bar of resources, left menu rail, right outliner, lens bar at the bottom),
look after Crusader Kings 3 (dark panels, gold rules, serif titles, heraldry). The wikis
(vic3.paradoxwikis.com/User_interface, ck3.paradoxwikis.com) could not be read from the dev
environment (bot challenge); the layout below comes from the games themselves and the user's screenshot.

## Screens
1. **Main menu** (before any match): logo, title, music. New kingdom · Load game · Settings · Multiplayer (later) · Credits.
   - New kingdom: kingdom name, banner colour. Then choose the starting county on the map (as before).
   - Single player = being a ruler. Multiplayer (later) = the MMO: people are dots with a name over the head; click one to see
     their character sheet with their own portrait.
2. **Match**.
3. **Game menu** (Esc or ☰): Resume · Save (file) · Load (file) · Leaderboard · Settings · Main menu.
   Saves are files the player keeps and opens in any browser.

## Match layout
| Region | Content |
|---|---|
| Top-left | Realm crest: banner + ruler portrait (placeholder), realm name and rank. Banner → Realm window; portrait → Character window. |
| Top bar | Resources, Victoria 3 style, each with a breakdown tooltip: Gold (economy in gold points, Victoria-like budget), Population, Levies, Prestige*, Piety*, Authority*, Mana* (*placeholder until designed). |
| Top-right | Moon, weekday/date/time, speeds, ☰ game menu. |
| Left rail | Windows: Realm, Economy, Military, Diplomacy, Vassals, Council*, Court*, Laws*, Faith*, Culture*, Innovations*, Decisions*, Intrigue*, Ledger. (*placeholder windows that say what will go there.) |
| Left windows | One at a time beside the rail, with tabs; the county window opens here too (CK3 holding view). |
| Right | Outliner: armies, wars, works and settlers, roads being built. Collapsible. |
| Bottom-centre | Action bar: raise army, men-at-arms, build road, found settlement (+ placeholders). |
| Bottom-left | Map modes (lenses). |
| Bottom-right | Chronicle (expandable). |

The leaderboard leaves the screen: it lives in the game menu and the Ledger. Slow games, little on screen by default.

## Later (not now)
- Diplomacy grows beyond war: alliances, pacts, marriages, trade, vassalage offers.
- Mana: to be designed.
- Own lore and a "create your kingdom" story once races and cultures exist.
