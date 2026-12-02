import { test } from "vitest";
import { writeFileSync } from "node:fs";
import { LANGUAGES } from "../../src/sim/names/languages";
import type { GeoKind } from "../../src/sim/names/types";
import {
  battleName, blazon, companyName, deity, epithet, faithName, festivalName, fullName, geoName, givenName, guildName, motto, orderName,
  placeName, rankTitle, realmName, saintName, settlementName, shipName, tavernName, uniqueNames, weaponName,
} from "../../src/sim/names/names";

const N = 20000;
const distinct = (f: (s: number) => string) => { const s = new Set<string>(); for (let i = 0; i < N; i++) s.add(f(i * 2654435761 >>> 0)); return s.size; };

test("write .planning/NAMES.md", () => {
  let md = `# Names of Astrenne — generated samples\n\nMade by \`src/sim/names/\` from our own sound rules per culture and race (no copied lists). Every name comes from a seed: the same seed always gives the same name. Cultures are working names until the lore names them. Regenerate with \`npx vitest run tests/sim/names.local.test.ts\`.\n\nTell me per culture what sounds wrong or right: sounds to add or ban, endings, place pieces, house style, ranks, mottos.\n`;
  // Variety: distinct names in ${N} draws.
  let total = 0;
  md += `\n## Variety (distinct results in ${N.toLocaleString("en")} draws)\n\n| Culture | Race | Men | Women | Families | Places | Rivers | Mountains | Realms |\n|---|---|---|---|---|---|---|---|---|\n`;
  for (const l of LANGUAGES) {
    const row = [distinct((s) => givenName(l.id, "male", s)), distinct((s) => givenName(l.id, "female", s)), distinct((s) => fullName(l.id, "male", s).split(" ").slice(1).join(" ")), distinct((s) => placeName(l.id, s).name), distinct((s) => geoName(l.id, "river", s)), distinct((s) => geoName(l.id, "mountain", s)), distinct((s) => realmName(l.id, s))];
    total += row.reduce((a, b) => a + b, 0);
    md += `| ${l.label} | ${l.race} | ${row.map((x) => x.toLocaleString("en")).join(" | ")} |\n`;
  }
  const shared = [tavernName, shipName, orderName, companyName, guildName, battleName, festivalName, weaponName, faithName].map((f) => distinct((s) => f("marcher", s)));
  md += `\nShared kinds (Marcher flavour, ${N.toLocaleString("en")} draws): taverns ${shared[0]}, ships ${shared[1]}, orders ${shared[2]}, companies ${shared[3]}, guilds ${shared[4]}, battles ${shared[5]}, festivals ${shared[6]}, weapons ${shared[7]}, faiths ${shared[8]}, coats of arms ${distinct((s) => blazon(s))}.\n\nAbout ${Math.round(total / 1000)}k distinct people, family and place names in this table alone.\n`;
  const kinds: GeoKind[] = ["river", "lake", "mountain", "range", "hills", "forest", "marsh", "sea", "bay", "island", "region", "pass", "plain", "desert", "cave"];
  for (const l of LANGUAGES) {
    const sx = (k: string) => [...k].reduce((a, c) => a * 31 + c.charCodeAt(0), 7) >>> 0;
    const u = (f: (s: number) => string, n: number, k: string) => uniqueNames(f, sx(l.id + k), n).join(", ");
    md += `\n## ${l.label} (${l.race})\n\n${l.blurb}\n\n`;
    md += `- **Men:** ${u((s) => givenName(l.id, "male", s), 20, "m")}\n`;
    md += `- **Women:** ${u((s) => givenName(l.id, "female", s), 20, "f")}\n`;
    md += `- **Full names:** ${u((s) => fullName(l.id, s % 2 ? "male" : "female", s), 8, "fn")}\n`;
    md += `- **Towns:** ${uniqueNames((s) => { const p = placeName(l.id, s); return `${p.name} *(${p.meaning})*`; }, sx(l.id + "p"), 12).join(", ")}, ${u((s) => settlementName(l.id, s), 4, "st")}\n`;
    md += `- **Geography:** ${kinds.filter((k) => l.geo[k]).map((k) => `${geoName(l.id, k, sx(l.id + k))}`).join(" · ")}\n`;
    md += `- **Realms:** ${u((s) => realmName(l.id, s), 6, "r")}\n`;
    md += `- **Ranks:** ${([1, 2, 3, 4] as const).map((k) => `${rankTitle(l.id, k, "male")}/${rankTitle(l.id, k, "female")}`).join(", ")}\n`;
    md += `- **Rulers:** ${[1, 2, 3, 4].map((s) => `${rankTitle(l.id, ((s % 4) + 1) as 1, s % 2 ? "male" : "female")} ${fullName(l.id, s % 2 ? "male" : "female", sx(l.id) + s)} ${epithet(l.id, sx(l.id) + s * 17)}`).join(" · ")}\n`;
    md += `- **Gods:** ${[1, 2, 3].map((s) => { const d = deity(l.id, sx(l.id) + s); return `${d.name} ${d.title}, god of ${d.domain}`; }).join(" · ")}; ${saintName(l.id, sx(l.id) + 9)}; faith: ${faithName(l.id, sx(l.id))}\n`;
    md += `- **Mottos:** ${uniqueNames((s) => `“${motto(l.id, s)}”`, sx(l.id + "mo"), 5).join(" · ")}\n`;
    md += `- **Orders and companies:** ${orderName(l.id, sx(l.id))} · ${orderName(l.id, sx(l.id) + 1)} · ${companyName(l.id, sx(l.id))} · ${guildName(l.id, sx(l.id))}\n`;
    md += `- **Taverns, ships, weapons:** ${tavernName(l.id, sx(l.id))} · ${tavernName(l.id, sx(l.id) + 1)} · the *${shipName(l.id, sx(l.id))}* · the *${shipName(l.id, sx(l.id) + 1)}* · ${weaponName(l.id, sx(l.id))} · ${weaponName(l.id, sx(l.id) + 1)}\n`;
    md += `- **Battles and festivals:** ${battleName(l.id, sx(l.id))} · ${battleName(l.id, sx(l.id) + 1)} · ${festivalName(l.id, sx(l.id))} · ${festivalName(l.id, sx(l.id) + 1)}\n`;
    md += `- **Arms:** ${blazon(sx(l.id))}; ${blazon(sx(l.id) + 1)}\n`;
  }
  writeFileSync(".planning/NAMES.md", md);
}, 300000);
