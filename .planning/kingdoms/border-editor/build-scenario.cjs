// Bakes the border editor's saved map into the game's Kingdoms scenario data.
// usage: node .planning/kingdoms/border-editor/build-scenario.cjs
const fs = require("fs"), path = require("path");
// regions.js is the editor page's own script: load it as a plain script
const R = new Function(fs.readFileSync(path.join(__dirname, "regions.js"), "utf8") + "\nreturn Regions;")();
const root = path.resolve(__dirname, "../../..");
const world = JSON.parse(fs.readFileSync(path.join(root, "public/world/avantrere/world.json"), "utf8"));
const st = R.unpack(JSON.parse(fs.readFileSync(path.join(__dirname, "saved-534.json"), "utf8")));
const G = R.prepare(world);
const res = R.compute(G, st);
const [L0, L1, L2] = res.levels;

const SHORT = { solaria: "Solaria", vellmar: "Vellmar", hvalland: "Hvalland", suvanto: "Suvanto", lodmark: "Lodmark", seren: "Seren", ommelands: "the Ommelands", kholmsk: "Kholmsk", valdora: "Valdora", gzaveti: "Gzaveti", kerdon: "Kerdon", llyswen: "Llyswen", caerddu: "Caer Ddu", varhely: "Várhely", ashwall: "the Ash Wall", ostrevel: "Old Ostrevel", argyra: "Argyra", urzhak: "Urzhak", burnt: "the Burnt Steppe", verge: "the Verge" };
const MERGE = { ostrevel_ultra: "solaria" }; // Solarian enclave: same crown
const realmKey = (i) => MERGE[L0.ids[i]] || L0.ids[i];
const realms = [], realmIdx = {};
for (let i = 0; i < L0.ids.length; i++) {
  const key = realmKey(i);
  if (realmIdx[key] != null) continue;
  const r = st.regions[key];
  realmIdx[key] = realms.length;
  realms.push({ key, name: SHORT[key] || r.n, title: (r.n || key).replace(/\s*\(.*\)\s*/, "").trim(), color: r.c, kind: r.k || "great", culture: r.cu || "hesperic", cells: 0, capital: -1 });
}
const cultureOfRealm = (ri) => realms[ri].culture;

// unique names
const used = new Set();
function uniqueName(id, culture) {
  for (let k = 0; k < 50; k++) { const n = R.genName(k ? id + "~" + k : id, culture); if (!used.has(n)) { used.add(n); return n; } }
  return R.genName(id, culture) + " " + id;
}
for (const r of realms) used.add(r.name);

const duchies = [], duchyIdx = new Int32Array(L1.ids.length).fill(-1);
for (let i = 0; i < L1.ids.length; i++) {
  const ri = realmIdx[realmKey(L1.parentIdx[i])];
  const id = L1.ids[i], reg = st.regions[id];
  let core, named = false;
  if (L1.virt[i]) core = realms[ri].name.replace(/^the /, "");
  else if (reg.n) { core = reg.n; named = true; used.add(core); }
  else core = uniqueName(id, cultureOfRealm(ri));
  duchyIdx[i] = duchies.length;
  duchies.push({ key: id, name: core, realm: ri, named, kind: reg && reg.k || "", cells: 0 });
}
const counties = [], countyIdx = new Int32Array(L2.ids.length).fill(-1);
for (let i = 0; i < L2.ids.length; i++) {
  const di = duchyIdx[L2.parentIdx[i]], ri = duchies[di].realm;
  const name = L2.virt[i] ? duchies[di].name.replace(/^(Duchy|County|Principality|Margraviate|Temple-Electorate|Free City|Abbey|Republic|Banate|Despotate|Theme|Archontate|Jarldom|Hold|Valley|City|Clan|Lordship|Grand Duchy|Pontifical See|Leagues|Crown domain) (of )?(the )?/, "").replace(/\s*\(.*\)/, "") : uniqueName(L2.ids[i], cultureOfRealm(ri));
  countyIdx[i] = counties.length;
  counties.push({ name, duchy: di, seat: -1, best: -1 });
}
const cellCounty = new Array(G.n).fill(-1);
for (let c = 0; c < G.n; c++) {
  const o = L2.owner[c]; if (o < 0) continue;
  const ci = countyIdx[o]; cellCounty[c] = ci;
  const k = counties[ci];
  // seat: the most populous cell, preferring the coast and rivers a little
  const score = G.pop[c] * (1 + (G.river[c] ? 0.3 : 0)) + (world.cells.coast[c] ? 0.05 : 0);
  if (score > k.best) { k.best = score; k.seat = c; }
  duchies[k.duchy].cells++; realms[duchies[k.duchy].realm].cells++;
}
// capitals: the most populous county seat of each duchy and realm
const pop = (c) => G.pop[c];
for (const d of duchies) d.capital = -1;
counties.forEach((k) => { const d = duchies[k.duchy]; if (d.capital < 0 || pop(k.seat) > pop(d.capital)) d.capital = k.seat; });
duchies.forEach((d) => { const r = realms[d.realm]; if (r.capital < 0 || pop(d.capital) > pop(r.capital)) r.capital = d.capital; });
for (const k of counties) delete k.best;
const out = { format: 1, year: 534, era: "AS", source: "border editor, saved " + new Date(st.savedAt || JSON.parse(fs.readFileSync(path.join(__dirname, "saved-534.json"), "utf8")).meta.savedAt).toISOString().slice(0, 10), cellCount: G.n, realms, duchies, counties, cellCounty };
fs.writeFileSync(path.join(root, "public/world/avantrere/kingdoms-534.json"), JSON.stringify(out));
console.log("realms", realms.length, "duchies", duchies.length, "counties", counties.length, "bytes", JSON.stringify(out).length);
console.log(realms.map((r) => r.name + ":" + r.cells).join(", "));
