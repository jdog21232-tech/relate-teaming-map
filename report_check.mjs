// Run the browser's report engine in Node (no browser, no network) on a list of questions and print JSON.
// Used by tests/test_report.py to check the page and `teaming report` give the same answers.
// Usage: node web/report_check.mjs questions.json  ->  [{question, parsed, sections, sources, markdown}, ...]
import { readFile } from "node:fs/promises";
import { openMarket, parse, prepare, report, toMarkdown, marketCounts } from "./research.js";

const here = (p) => new URL(p, import.meta.url);
const M = prepare(JSON.parse(await readFile(here("./data/market.json"), "utf8")));
const t0 = performance.now();
const db = await openMarket(M, await readFile(here("./vendor/relate-wasm/relate_bg.wasm")));
const loadMs = performance.now() - t0;
const qs = JSON.parse(await readFile(process.argv[2], "utf8"));
const out = qs.map((q) => {
  const parsed = parse(q, M);
  const r = report(db, M, parsed);
  return { question: q, parsed, sections: r.sections, sources: r.sources.map((s) => s.key), markdown: toMarkdown(r, M, "2026-12-18"), ms: r.ms };
});
console.log(JSON.stringify({ load_ms: loadMs, counts: marketCounts(db), results: out }));
