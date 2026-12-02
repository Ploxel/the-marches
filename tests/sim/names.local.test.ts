import { test } from "vitest";
import { writeFileSync } from "node:fs";
import { LANGUAGES } from "../../src/sim/names/languages";
import { epithet, fullName, givenName, houseName, motto, placeName, uniqueNames } from "../../src/sim/names/names";
test("write .planning/NAMES.md", () => {
  let md = `# Names of Astrenne — generated samples\n\nMade by \`src/sim/names/\` from our own sound rules per culture and race (no copied lists). Every name comes from a seed, so the same seed always gives the same name. Cultures are working names until the lore names them. Regenerate with \`npx vitest run tests/sim/names.local.test.ts\`.\n\nTell me what sounds wrong or right per culture: sounds to add or ban, endings, place-name pieces, house style, mottos.\n`;
  for (const l of LANGUAGES) {
    md += `\n## ${l.label} (${l.race})\n\n${l.blurb}\n\n`;
    md += `- **Men:** ${uniqueNames((s) => givenName(l.id, "male", s), 11, 16).join(", ")}\n`;
    md += `- **Women:** ${uniqueNames((s) => givenName(l.id, "female", s), 12, 16).join(", ")}\n`;
    md += `- **Places:** ${uniqueNames((s) => { const p = placeName(l.id, s); return `${p.name} (${p.meaning})`; }, 13, 10).join(", ")}\n`;
    md += `- **Houses:** ${uniqueNames((s) => houseName(l.id, s), 14, 8).join(", ")}\n`;
    md += `- **Rulers:** ${[1, 2, 3, 4].map((s) => `${fullName(l.id, s % 2 ? "male" : "female", s * 31)} ${epithet(l.id, s * 17)}`).join(" · ")}\n`;
    md += `- **Mottos:** ${uniqueNames((s) => `“${motto(l.id, s)}”`, 15, 5).join(" · ")}\n`;
  }
  writeFileSync(".planning/NAMES.md", md);
});
