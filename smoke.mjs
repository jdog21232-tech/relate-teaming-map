// Node smoke test for the browser view: node web/smoke.mjs  (no browser, no network)
import { readFile } from "node:fs/promises";
import { counts, departments, expand, graph, openGraph, partners, path } from "./graph.js";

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

const ok = rows.length && p && p.hops === 5 && g.nodes.size >= 7 && g.pathIds.length === 6 && need.every((l) => labels[l] > 0)
  && connected && e.nodes.size > 1 && e.rows <= 40;
if (!ok) { console.error("SMOKE FAILED"); process.exit(1); }
console.log("smoke ok");
