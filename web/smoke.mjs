// Node smoke test for the browser view: node web/smoke.mjs  (no browser, no network)
import { readFile } from "node:fs/promises";
import { counts, departments, expand, firm, graph, network, openGraph, partners, path } from "./graph.js";
import { renderFirm } from "./firmpanel.js";
import { openMarket, parse, prepare, report, toMarkdown, validateFilters } from "./research.js";

const here = (p) => new URL(p, import.meta.url);
const t0 = performance.now();
const db = await openGraph(JSON.parse(await readFile(here("./data/slice.json"), "utf8")), await readFile(here("./vendor/relate-wasm/relate_bg.wasm")));
const t1 = performance.now();
console.log("loaded", counts(db), `${(t1 - t0).toFixed(0)} ms`);
console.log("departments", departments(db).length);
const rows = partners(db, "MN", null);
const t2 = performance.now();
console.log("MN partners", rows.length, rows[0], `${(t2 - t1).toFixed(0)} ms`);
const army = partners(db, "MN", "097");
console.log("MN partners on DoD awards", army.length);
const p = path(db, rows[0].example);
console.log("path", p);

// The live graph behind the first answer: full path plus the pair's neighbourhood.
const g = graph(db, rows[0].example);
const labels = {};
for (const n of g.nodes.values()) labels[n.labels[0]] = (labels[n.labels[0]] || 0) + 1;
console.log("graph", { rows: g.rows, nodes: g.nodes.size, rels: g.rels.size, path: g.pathIds.length, ms: +g.ms.toFixed(1), labels });
const need = ["Agency", "SubAgency", "Office", "Award", "Subaward", "Recipient", "Place"];
const rels = [...g.rels.values()];
const connected = rels.every((r) => g.nodes.has(r.start_node) && g.nodes.has(r.end_node));

// Expand one node (the subcontractor): one hop, capped.
const sub = [...g.nodes.values()].find((n) => n.id === g.pathIds[g.pathIds.length - 1]);
const e = expand(db, sub.labels[0], sub.properties.key);
console.log("expand", sub.properties.name, { rows: e.rows, nodes: e.nodes.size, capped: e.capped, ms: +e.ms.toFixed(1) });

// The teaming network: derived TEAMED_WITH links and corporate families, built in the page after loading.
const nTeamed = JSON.parse(db.execute("MATCH ()-[t:TEAMED_WITH]->() RETURN count(t) AS c", null)).rows[0].c;
const nFam = JSON.parse(db.execute("MATCH (f:Family) RETURN count(f) AS c", null)).rows[0].c;
// Busiest sub in the slice, so every list has rows to check.
const busy = JSON.parse(db.execute("MATCH (p:Recipient)-[:TEAMED_WITH]->(s:Recipient) WITH s, count(p) AS n ORDER BY n DESC LIMIT 1 RETURN s.key AS k, s.name AS name", null)).rows[0];
const fam = JSON.parse(db.execute("MATCH (r:Recipient)-[:IN_FAMILY]->() RETURN r.key AS k LIMIT 1", null)).rows[0];
const nVeh = JSON.parse(db.execute("MATCH (v:Vehicle) RETURN count(v) AS c", null)).rows[0].c;
const ord = JSON.parse(db.execute("MATCH (a:Award)-[:UNDER]->(:Vehicle) RETURN a.key AS k LIMIT 1", null)).rows[0];
const net = network(db, busy.k, fam.k, ord.k);
console.log("network", { teamed: nTeamed, families: nFam, firm: busy.name, intros: net.intros.length, rivals: net.rivals.length, family: net.family.length, vehicles: nVeh, umbrella: net.umbrella.length, firstIntro: net.intros[0] });

// The firm window behind one warm-intro card: its partners must number the card's "possible introducers".
const fi = firm(db, net.intros[0].key, { kind: "intros", me: busy.k });
const fiPeers = new Set(fi.link.map((r) => r.peer_key)).size;
// Its rendered window: every value filled in, and the prime count labelled as the slice's (awards with subcontracts only).
const fiHtml = ["intros", "rivals", "family"].map((kind) => renderFirm(firm(db, net[kind][0].key, { kind, me: busy.k, prime: fam.k }), { kind, meName: busy.name })).join("");
const fiOk = !/undefined|NaN|\[object/.test(fiHtml) && fiHtml.includes("with subcontracts") && fiHtml.includes("No contact details (email, phone");
console.log("firm window", { html: fiOk, firm: fi.profile.name, introducers: net.intros[0].introducers, peers: fiPeers, primeAwards: fi.prime.awards, ms: +fi.ms.toFixed(1) });

const ok = fiOk && fiPeers === net.intros[0].introducers && fi.profile.name === net.intros[0].name && nTeamed === 813 && nFam > 0 && nVeh > 0 && net.intros.length && net.rivals.length && net.family.length && net.umbrella.length && rows.length && p && p.hops === 5 && g.nodes.size >= 7 && g.pathIds.length === 6 && need.every((l) => labels[l] > 0)
  && connected && e.nodes.size > 1 && e.rows <= 40;
// Market research tab: the market graph loads, a sample question answers with cited sources, refusals run no query.
const M = prepare(JSON.parse(await readFile(here("./data/market.json"), "utf8")));
const mdb = await openMarket(M, await readFile(here("./vendor/relate-wasm/relate_bg.wasm")));
const cases = JSON.parse(await readFile(here("../tests/report_cases.json"), "utf8"));
const bad = cases.filter((c) => { const p = parse(c.q, M); return c.error ? p.error?.kind !== c.error : !!p.error; }).map((c) => c.q);
const sd = report(mdb, M, parse("Who buys engineering services in Minnesota?", M));
// a topic broader than its words (cyber -> general IT codes) must say so on the page and in the brief
const cy = report(mdb, M, parse("Who buys cybersecurity in South Dakota?", M));
const cyNote = cy.notes.some((n) => n.startsWith("No NAICS code is specific to cybersecurity")) && toMarkdown(cy, M, "2026-12-18").includes("No NAICS code is specific");
const md = toMarkdown(sd, M, "2026-12-18");
const html = await readFile(here("./index.html"), "utf8");
const samples = [...html.matchAll(/<button type="button" class="chip">([^<]+)<\/button>/g)].map((m) => m[1].replace(/&amp;/g, "&"));
const emptySamples = samples.filter((q) => { const r = report(mdb, M, parse(q, M)); return r.error || (r.mode !== "firm" && !r.sections.summary[0].awards) || !r.sources.length; });
console.log("samples", samples.length, "empty", emptySamples);
const vf = JSON.stringify(validateFilters({ states: ["North Dakota", "nd"], buyer: "the VA", cypher: "MATCH (n) DETACH DELETE n" }, M));
console.log("local model form", vf);
const rsOk = vf === '{"filters":{"states":["ND"],"agency":"036"},"focus":null}' && !bad.length && samples.length >= 4 && !emptySamples.length && sd.sections.summary[0].awards > 0 && sd.sources.length > 0 && sd.sources.every((s) => s.url.startsWith("https://www.usaspending.gov/award/"))
  && md.includes("## 8. Sources") && !/undefined|NaN|null/.test(md) && cyNote && !md.includes("every figure");
console.log("research", { cases: cases.length, parse_mismatch: bad, awards: sd.sections.summary[0].awards, cyber_note: cyNote, sources: sd.sources.length, ms: +sd.ms.toFixed(0) });
if (!ok || !rsOk) { console.error("SMOKE FAILED"); process.exit(1); }
console.log("smoke ok");
