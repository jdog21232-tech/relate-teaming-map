// Node smoke test for the browser view: node web/smoke.mjs  (no browser, no network)
import { readFile } from "node:fs/promises";
import { counts, departments, openGraph, partners, path } from "./graph.js";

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
if (!rows.length || !p || p.hops !== 5) process.exit(1);
