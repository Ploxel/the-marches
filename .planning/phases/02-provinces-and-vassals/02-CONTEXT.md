# Phase 2 (first slice): Provinces and vassals - Context

**Gathered:** 2026-11-29 · **Status:** executing inline

User picked "Fase 2: provincias/vasallos" after Phase 1.5 diplomacy. This slice covers the vassalage half of the roadmap's Phase 2 (VASS-01, VASS-02) plus a CK3-style duchy layer. Manual fief construction (FIEF-01/02, AoE-style city layout) stays in the roadmap notes as the next Phase 2 slice. CK3 is the inspiration; rules and numbers are ours.

<decisions>
- **D-63 Duchies (provinces):**
  - Each match groups its counties into duchies of about 9 counties (farthest-point seeds, then BFS over the county graph). Islands form their own duchies.
  - Each duchy is named after its seat county ("Duchy of X").
  - Duchies are generated per match like counties, so they are not fixed to the Azgaar export.
- **D-64 Duchy titles:**
  - A realm holding at least half of a duchy's counties (itself or through its vassals) may create the title for 150 gold.
  - The holder gets +10 % tax in the duchy's counties it holds directly and +1 domain limit per title.
  - The title gives a *duchy claim* casus belli: the war goal is every county of that duchy held by the target's realm.
  - A title whose holder no longer holds any of its counties lapses.
- **D-65 Vassals:**
  - A realm may have a liege (`Realm.liege`).
  - A vassal pays its liege a share of its counties' tax, and the liege can raise a share of the vassal's county levies.
  - The share depends on the obligation level: Low 10 % / 15 %, Normal 20 % / 30 %, High 30 % / 45 %.
  - Vassals fight on their liege's side in every war (side membership is inherited through the liege chain).
  - Liege and vassals share military access.
  - A vassal never declares war, except to win its independence.
  - Vassal land counts toward the liege's dominance victory and leaderboard.
  - On the map a vassal shows in its liege's colour, with its own colour on its inner band.
- **D-66 Gaining vassals:**
  - Winning a *subjugation* war makes the minor a vassal instead of annexing it.
  - *Offer vassalage* (diplomacy) to an independent minor: it accepts when opinion + 25 × log₂(our strength ÷ theirs) ≥ 30.
  - *Grant a county* to one of your knights: the knight becomes the ruler of a new vassal realm. This relieves the domain limit.
  - *Absorb a vassal* after 10 years of service, when its opinion of you is ≥ 0, for 60 gold per county: its land becomes yours.
- **D-67 Vassal opinion, contract and tyranny:**
  - Opinion of the liege adds:
    - obligations (Low +15, Normal 0, High −20);
    - the liege's might (+10 if more than 3× stronger);
    - years of service (+1 per year, up to +10);
    - tyranny.
  - *Revoking* a vassal's county breaks the contract: every vassal of that liege gets −40 tyranny opinion, decaying over 10 years.
  - Vassals with opinion below −25 may declare an *independence war*.
    - If they win, they become independent.
    - If they lose, the liege absorbs them.
- **D-68 Map:**
  - Realm borders are drawn between top-level realms.
  - Vassal borders are a medium line.
  - Duchy borders are a faint line from mid zoom.
  - Realm names cover the whole realm (liege plus vassals).
- **D-69 AI:**
  - Kingdoms create duchy titles when eligible and solvent, and prefer duchy claims for border wars.
  - They offer vassalage to weak minor neighbours before reaching for war.
  - They grant far rural land to knights when over the domain limit, and absorb loyal old vassals.
  - Unhappy vassals revolt.
</decisions>

<deferred>
- Kingdom-tier vassals, vassal councils/factions, de jure drift, kingdom/empire titles, the player as someone's vassal.
- Manual fief construction (the next Phase 2 slice).
</deferred>
