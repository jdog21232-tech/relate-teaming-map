// Market research engine for the browser (no DOM): load web/data/market.json into an in-memory Relate graph (WASM),
// read a plain-language question into filters, run the report's Cypher, and write the Markdown brief.
// The Cypher, the parser's word lists and the buyer/firm names all come from market.json, which web/export_market.py
// copies from teaming/report.py, so the page and `teaming report` run the same queries over the same records.
// The parser and Markdown writer below are line-for-line ports of teaming/report.py (tests/test_report.py runs both).
import init, { RelateDb } from "./vendor/relate-wasm/relate.js";

const LABELS = ["Award", "Subaward", "Recipient", "Office", "SubAgency", "Agency", "NAICS", "SetAside", "Place"];
// Same text as teaming/import.py DERIVE["TEAMED_WITH"] (tests/test_report.py keeps them equal).
export const TEAMED_WITH = `MATCH (p:Recipient)<-[:AWARDED_TO]-(a:Award)-[:HAS_SUBAWARD]->(s:Subaward)-[:SUBAWARDED_TO]->(b:Recipient)
WHERE p <> b
WITH p, b, count(DISTINCT s) AS subawards, count(DISTINCT a) AS awards, sum(coalesce(s.amount, 0.0)) AS dollars
CREATE (p)-[:TEAMED_WITH {subawards: subawards, awards: awards, dollars: dollars}]->(b)`;

function run(db, cypher, params) {
  const r = JSON.parse(db.execute(cypher, params ? JSON.stringify(params) : null));
  if (r.error) throw new Error(`${r.error}\n${cypher}`);
  return r.rows;
}

// Load the market graph. onStep(label, done, total) reports progress for the loading bar.
export async function openMarket(market, wasm, onStep = () => {}) {
  await init(wasm ? { module_or_path: wasm } : undefined);
  const db = new RelateDb();
  for (const label of LABELS) run(db, `CREATE INDEX FOR (n:${label}) ON (n.key)`);
  const total = Object.values(market.nodes).reduce((t, r) => t + r.length, 0) + market.rels.reduce((t, g) => t + g.pairs.length, 0);
  let done = 0;
  const tick = async (what) => { onStep(what, done, total); await new Promise((r) => setTimeout(r, 0)); };
  for (const [label, rows] of Object.entries(market.nodes)) {
    for (let i = 0; i < rows.length; i += 1500) {
      run(db, `UNWIND $rows AS row CREATE (n:${label}) SET n = row`, { rows: rows.slice(i, i + 1500) });
      done += Math.min(1500, rows.length - i);
      await tick("records");
    }
  }
  for (const g of market.rels) {
    for (let i = 0; i < g.pairs.length; i += 2000) {
      run(db, `UNWIND $rows AS row MATCH (a:${g.from} {key: row[0]}), (b:${g.to} {key: row[1]}) CREATE (a)-[:${g.type}]->(b)`,
        { rows: g.pairs.slice(i, i + 2000) });
      done += Math.min(2000, g.pairs.length - i);
      await tick("links");
    }
  }
  run(db, TEAMED_WITH);
  onStep("ready", total, total);
  return db;
}

export function marketCounts(db) {
  return {
    nodes: run(db, "MATCH (n) RETURN count(n) AS c")[0].c,
    rels: run(db, "MATCH ()-[r]->() RETURN count(r) AS c")[0].c,
    awards: run(db, "MATCH (a:Award {stub:false}) RETURN count(a) AS c")[0].c,
  };
}

// ------------------------------------------------------------------ the question parser (port of report.parse)
const SUFFIXES = new Set(["INC", "INCORPORATED", "LLC", "LLP", "LP", "LTD", "CO", "CORP", "CORPORATION", "COMPANY", "THE"]);
export function normName(s) {
  let t = String(s || "").toUpperCase().replace(/\([^)]*\)/g, " ");
  t = t.split("L.L.C.").join("LLC").split("&").join(" AND ").replace(/[^A-Z0-9 ]/g, " ");
  const words = t.split(/\s+/).filter(Boolean);
  while (words.length > 1 && SUFFIXES.has(words[words.length - 1])) words.pop();
  return words.join(" ");
}
const rx = (p) => new RegExp(p, "i");
const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
export function orgAliases(name) {
  const low = String(name || "").toLowerCase();
  const out = new Set([low]);
  const short = low.replace(/^(u\.s\. )?department of (the )?/, "");
  if (short !== low && short.split(/\s+/).filter(Boolean).length >= 2) out.add(short);
  return out;
}
const title = (s) => s.replace(/\b\w/g, (c) => c.toUpperCase());

export function parse(question, M) {
  let q = question;
  const V = M.vocab, names = M.names;
  const asked = q;
  let low = " " + q.toLowerCase() + " ";
  const out = { question, filters: {}, focus: "overview", mode: "market", read: [], notes: [], error: null };
  const f = out.filters;
  for (const [p, msg] of V.out_of_scope) {
    if (rx(p).test(low)) { out.error = { kind: "out_of_scope", message: msg }; return out; }
  }
  // firm first; its words are blanked out so "... Consulting" does not also read as a service or a buyer
  const nq = " " + normName(q) + " ";
  const hits = Object.keys(names.firms).filter((n) => nq.includes(" " + n + " "));
  let firm = null;
  if (hits.length) {
    const n = hits.reduce((a, b) => (b.length > a.length ? b : a));
    firm = names.firms[n];
    f.firm = firm.keys;
    out.firm_name = firm.name;
    for (const w of n.toLowerCase().split(" ")) {
      low = low.replace(new RegExp("\\b" + escRe(w) + "\\b", "g"), " ");
      q = q.replace(new RegExp("\\b" + escRe(w) + "\\b", "gi"), " ");
    }
  }
  let states = [];
  for (const [code, name] of Object.entries(V.states)) {
    if (rx("\\b" + name.toLowerCase() + "\\b").test(low) || new RegExp("\\b" + code + "\\b").test(q)) states.push(code);
  }
  if (low.includes("upper midwest") || low.includes("five states") || low.includes("5 states")) states = states.length ? states : ["SD", "MN", "IA", "NE", "ND"];
  const others = V.other_states.filter((s) => rx("\\b" + s + "\\b").test(low));
  if (states.length) { f.states = states; out.read.push({ kind: "states", label: "Performed in " + states.join(", ") }); }
  if (others.length) {
    const msg = "Coverage today is SD, MN, IA, NE and ND (place of performance). " + others.map(title).join(", ") +
      " is outside it; nationwide data is on the roadmap.";
    if (!states.length) { out.error = { kind: "coverage", message: msg }; return out; }
    out.notes.push(msg);
  }
  const six = [...q.matchAll(/\b\d{6}\b/g)].map((m) => m[0]);
  let codes = six.filter((c) => c in V.naics);
  const unknown = six.filter((c) => !(c in V.naics));
  let topic = null;
  const labels = [];
  if (!codes.length) {
    for (const [p, cs, label, cs_flag] of V.naics_topics) {
      if (cs_flag ? new RegExp(p).test(q) : rx(p).test(low)) {
        if (label === "IT" && topic) continue;
        for (const c of cs) if (!codes.includes(c)) codes.push(c);
        topic = topic ? topic + ", " + label : label;
        labels.push(label);
      }
    }
  }
  if (unknown.length) {
    const msg = "NAICS " + unknown.join(", ") + " is not in this data; it covers " + M.naics_order.join(", ") + ".";
    if (!codes.length) { out.error = { kind: "coverage", message: msg }; return out; }
    out.notes.push(msg);
  }
  if (codes.length) {
    f.naics = codes;
    out.read.push({ kind: "naics", label: "NAICS " + codes.join(", ") + (topic ? ` (from '${topic}')` : "") });
    for (const x of labels) if (x in V.topic_notes) out.notes.push(V.topic_notes[x]);
  }
  const sa = [], saLabel = [];
  for (const [p, cs, label] of V.set_aside_words) {
    if (rx(p).test(low)) { for (const c of cs) if (!sa.includes(c)) sa.push(c); saLabel.push(label); }
  }
  if (sa.length) {
    f.set_aside = sa;
    out.read.push({ kind: "set_aside", label: "Set-aside: " + saLabel.join(", ") });
    if (saLabel.includes("SDVOSB") && /\bveteran/.test(low)) out.notes.push(V.veteran_note);
  }
  let best = null;
  for (const [p, label, code] of V.agency_aliases) {
    const m = low.match(rx(p));
    if (m && (best === null || m[0].length > best[0])) best = [m[0].length, label, code];
  }
  for (const [label, code, name] of names.orgs) {
    for (const alias of orgAliases(name)) {
      if (alias.length >= 4 && new RegExp("\\b" + escRe(alias) + "\\b").test(low)) {
        if (best === null || alias.length > best[0] || (alias.length === best[0] && label === "SubAgency")) best = [alias.length, label, code];
      }
    }
  }
  if (best) {
    const hit = names.orgs.find(([l, c]) => l === best[1] && c === best[2]);
    f[best[1] === "Agency" ? "agency" : "subagency"] = best[2];
    out.read.push({ kind: "agency", label: "Buyer: " + (hit ? hit[2] : best[2]) });
  }
  const ys = new Set();
  for (const m of low.matchAll(/\bfy ?(?:20)?(2[0-9])\b/g)) ys.add(2000 + Number(m[1]));
  for (const m of low.matchAll(/\b(20[12][0-9])\b/g)) ys.add(Number(m[1]));
  const yrs = [...ys].sort((a, b) => a - b);
  if (yrs.length) {
    const inside = yrs.filter((y) => y >= 2024 && y <= 2026);
    if (!inside.length) { out.error = { kind: "coverage", message: "This data covers FY2024 to FY2026 only." }; return out; }
    if (inside.length < yrs.length) out.notes.push("Only FY2024 to FY2026 is in this data; other years were left out.");
    if (/\bsince\b|\bafter\b|\bfrom (fy ?)?20|\bonward/.test(low) && inside.length === 1) f.fy_from = inside[0];
    else { f.fy_from = inside[0]; f.fy_to = inside[inside.length - 1]; }
    const fy = "Latest action in " + (!f.fy_to ? `FY${f.fy_from} or later` : f.fy_to === f.fy_from ? `FY${f.fy_from}` : `FY${f.fy_from}-FY${f.fy_to}`);
    out.read.push({ kind: "fy", label: fy });
  }
  const quoted = asked.match(/"([^"]{3,})"/);
  if (quoted) {
    const words = (quoted[1].toLowerCase().match(/[a-z0-9]+/g) || []).filter((w) => w.length >= 3 && !V.filler.includes(w));
    if (words.length) { f.words = words; out.read.push({ kind: "words", label: "Description contains: " + words.join(" + ") }); }
  }
  if (firm) out.read.push({ kind: "firm", label: "Firm: " + firm.name });
  for (const [p, focus] of V.focus) if (rx(p).test(low)) { out.focus = focus; break; }
  const marketFilters = Object.keys(f).filter((k) => k !== "firm");
  if (f.firm && (!marketFilters.length || out.focus === "intros" || out.focus === "teaming")) out.mode = "firm";
  if (!Object.keys(f).length && out.focus === "overview" && !/market|overview|landscape|summar/.test(low)) {
    out.error = { kind: "unread", message: "No filter or topic found in that question. Try a sample question, " +
      "or name a service (e.g. cybersecurity, engineering), a state, a buyer or a set-aside." };
  }
  if (!Object.keys(f).length && !out.error) out.notes.push("No filter found, so the report covers every award in the data.");
  return out;
}

export function params(f) {
  const v = (k) => (f[k] === undefined || f[k] === "" || (Array.isArray(f[k]) && !f[k].length) ? null : f[k]);
  return { naics: v("naics"), states: v("states"), set_aside: v("set_aside"), agency: v("agency"), subagency: v("subagency"),
    fy_from: v("fy_from"), fy_to: v("fy_to"), words: v("words"), firm: v("firm") };
}

// Run the report for a parsed question (or a parse result whose filters the user edited).
export function report(db, M, parsed) {
  const t0 = performance.now();
  const out = { ...parsed, sections: {}, cypher: {}, sources: [], data_as_of: M.data_as_of, coverage: M.coverage };
  if (parsed.error) { out.ms = performance.now() - t0; return out; }
  const p = params(parsed.filters);
  if (parsed.mode !== "firm") {
    p.awards = run(db, M.queries.matched, p).map((r) => r.key);
    out.cypher.matched = M.queries.matched;
  }
  const set = parsed.mode === "firm" ? M.queries.firm : M.queries.sections;
  for (const [name, cypher] of Object.entries(set)) { out.sections[name] = run(db, cypher, p); out.cypher[name] = cypher; }
  const keys = [];
  for (const rows of Object.values(out.sections)) for (const r of rows) for (const k of r.cites || []) if (!keys.includes(k)) keys.push(k);
  for (const r of out.sections.awards || []) if (!keys.includes(r.key)) keys.push(r.key);
  const byKey = {};
  if (keys.length) for (const r of run(db, M.queries.sources, { keys })) byKey[r.key] = r;
  out.sources = keys.filter((k) => byKey[k]).map((k) => byKey[k]);
  out.ms = performance.now() - t0;
  return out;
}

// ------------------------------------------------------------------ the local model fills the filter form only
export function validateFilters(obj, M) {
  if (!obj || typeof obj !== "object") return null;
  const V = M.vocab, out = {};
  const lst = (v) => (Array.isArray(v) ? v : v ? [v] : []);
  const naics = lst(obj.naics).map(String).filter((c) => c in V.naics);
  const byName = Object.fromEntries(Object.entries(V.states).map(([c, n]) => [n.toLowerCase(), c]));
  const states = [...new Set(lst(obj.states).map((s) => byName[String(s).trim().toLowerCase()] || String(s).trim().toUpperCase()))].filter((s) => s in V.states);
  const sa = lst(obj.set_aside).map((s) => String(s).toUpperCase()).filter((s) => s in V.set_asides && s !== "NONE");
  if (naics.length) out.naics = naics;
  if (states.length) out.states = states;
  if (sa.length) out.set_aside = sa;
  const buyer = String(obj.buyer || "").trim().toLowerCase();
  if (buyer) {
    const hit = M.names.orgs.find(([, , name]) => orgAliases(name).has(buyer));
    const alias = hit ? null : V.agency_aliases.find(([p]) => rx(p).test(" " + buyer + " "));
    if (hit) out[hit[0] === "Agency" ? "agency" : "subagency"] = hit[1];
    else if (alias) out[alias[1] === "Agency" ? "agency" : "subagency"] = alias[2];
  }
  for (const k of ["fy_from", "fy_to"]) { const y = parseInt(obj[k], 10); if (y >= 2024 && y <= 2026) out[k] = y; }
  const focus = String(obj.focus || "");
  return Object.keys(out).length ? { filters: out, focus: focus in M.focus_titles ? focus : null } : null;
}

export function filterPrompt(M) {
  const V = M.vocab;
  const naics = M.naics_order.map((c) => `${c} (${V.naics[c]})`).join(", ");
  const sas = Object.entries(V.set_asides).filter(([c]) => c !== "NONE").map(([c, d]) => `${c} (${d})`).join(", ");
  return `You fill a search form for US federal contract market research. Never answer the question.
Reply with ONE JSON object and nothing else, using only these values:
{"naics": [codes from: ${naics}],
 "states": [place of performance, from: SD, MN, IA, NE, ND],
 "set_aside": [codes from: ${sas}],
 "buyer": "a federal department or agency named in the question, or ''",
 "fy_from": 2024-2026 or null, "fy_to": 2024-2026 or null,
 "focus": one of overview, buyers, winners, set_asides, small, teaming}
Leave a field empty when the question does not ask for it.`;
}

// ------------------------------------------------------------------ Markdown (port of report.to_markdown)
export function money(n) {
  n = n || 0;
  const a = Math.abs(n);
  if (a >= 1e9) return `$${(n / 1e9).toFixed(1)}B`;
  if (a >= 1e6) return `$${(n / 1e6).toFixed(1)}M`;
  if (a >= 1e3) return `$${(n / 1e3).toFixed(0)}K`;
  return "$" + Math.round(n).toLocaleString("en-US");
}
const pct = (a, b) => (b ? `${((100 * a) / b).toFixed(0)}%` : "n/a");
const cell = (s) => String(s ?? "").split("|").join("/").split("\n").join(" ");
const n0 = (x) => Number(x || 0).toLocaleString("en-US");
const place = (x) => `${x.city || ""} ${x.state || ""}`.trim();

// The table blocks of the brief, shared by the Markdown writer and the page (same titles, columns and order).
export function blocks(r, M) {
  const sa = M.vocab.set_asides;
  if (r.mode === "firm") return [
    ["prime", "Prime awards by buyer", ["Buyer", "Awards", "Lifetime obligated", "Sources"], (x) => [x.name, x.awards, money(x.dollars), x.cites]],
    ["subs_for", "Primes this firm subcontracts for", ["Prime", "Subawards", "Amount", "Sources"], (x) => [x.name, x.subawards, money(x.dollars), x.cites]],
    ["hires", "Subcontractors this firm hires", ["Subcontractor", "State", "Subawards", "Amount", "Sources"], (x) => [x.name, x.state, x.subawards, money(x.dollars), x.cites]],
    ["intros", "Warm introductions (primes one partner away)", ["Prime", "Introducers", "Ask"], (x) => [x.name, x.introducers, x.via.join(", ")]],
    ["rivals", "Firms that sub to the same primes", ["Firm", "Shared primes", "Primes"], (x) => [x.name, x.shared, x.primes.join(", ")]],
  ];
  return [
    ["buyers", "Who buys this (buying sub-agencies)", ["Buyer", "Department", "Awards", "Lifetime obligated", "Top offices", "Sources"],
      (x) => [x.name, x.parent, x.awards, money(x.dollars), x.offices.join("; "), x.cites]],
    ["winners", "Who holds this work today (prime firms)", ["Firm", "Based", "Small?", "Flags", "Awards", "Lifetime obligated", "Sources"],
      (x) => [x.name, place(x), x.small ? "yes" : "", x.flags.join(", "), x.awards, money(x.dollars), x.cites]],
    ["set_asides", "Set-aside history", ["Set-aside", "Awards", "Lifetime obligated", "Sources"],
      (x) => [sa[x.code] || (x.code === "?" ? "Not reported in this data" : x.code), x.awards, money(x.dollars), x.cites]],
    ["small", "Small-business sources already doing this work", ["Firm", "Based", "Role", "Flags", "Records", "As prime", "As sub", "Sources"],
      (x) => [x.name, place(x), x.roles.join(" + "), x.flags.join(", "), x.records, money(x.prime_dollars), money(x.sub_dollars), x.cites]],
    ["teaming", "Teaming: primes that subcontract this work", ["Prime", "Subcontractor", "Sub based", "Subawards", "Amount", "Sources"],
      (x) => [x.prime, x.sub, x.sub_state, x.subawards, money(x.dollars), x.cites]],
  ];
}

const plural = (n, one, many) => `${n || 0} ${n === 1 ? one : many}`;

export function summaryLines(r) {
  const s = (r.sections.summary || [{}])[0] || {}, t = (r.sections.subtotals || [{}])[0] || {};
  return [
    `${n0(s.awards)} prime awards with their latest action in FY${s.fy_min}${s.fy_max !== s.fy_min ? `-FY${s.fy_max}` : ""}; ${money(s.dollars)} total obligated over the life of these awards; ${plural(s.buyers, "buying sub-agency", "buying sub-agencies")}; ${plural(s.primes, "prime firm", "prime firms")}.`,
    `Small-business primes: ${n0(s.small_awards)} awards, ${money(s.small_dollars)} (${pct(s.small_dollars || 0, s.dollars || 0)} of dollars).`,
    `Set-aside reported on ${n0(s.set_aside_reported)} awards; ${n0(s.set_aside_awards)} of them used one.`,
    `Subcontracting: ${n0(t.subawards)} subcontracts worth ${money(t.sub_dollars)} reported under ${n0(t.awards_with_subs)} of these awards.`,
  ];
}

export function toMarkdown(r, M, today) {
  today = today || new Date().toISOString().slice(0, 10);
  const num = {};
  r.sources.forEach((s, i) => { num[s.key] = i + 1; });
  const cite = (keys) => (keys || []).filter((k) => k in num).map((k) => `[${num[k]}]`).join(" ");
  const L = [`# Market research brief: ${r.question || "custom filters"}`, "",
    `Prepared ${today} with Teaming Map (JustGreen Technology). Draft for the contracting officer's review; ` +
    "each table row cites up to three of its largest award records (listed under Sources); totals and counts " +
    "come from the queries described under Method.", "", "## 1. Question and scope", ""];
  if (r.question) L.push(`- Question: "${r.question}"`);
  L.push("- Read as: " + (r.read.map((c) => c.label).join("; ") || "no filters (all records)"));
  for (const n of r.notes) L.push(`- Note: ${n}`);
  L.push(`- Data: USAspending.gov, pulled ${r.data_as_of}: ${r.coverage}.`, "");
  if (r.error) { L.push("## Result", "", r.error.message, ""); return L.join("\n"); }
  if (r.mode === "firm") L.push(`## 2. Firm profile: ${r.firm_name}`, "");
  else {
    L.push("## 2. Summary", "");
    if (!((r.sections.summary || [])[0] || {}).awards) { L.push("- " + M.empty, ""); return L.join("\n"); }
    for (const s of summaryLines(r)) L.push("- " + s);
    L.push("");
  }
  let n = 3;
  for (const [key, ttl, head, row] of blocks(r, M)) {
    const rows = r.sections[key] || [];
    L.push(`## ${n}. ${ttl}`, "");
    n += 1;
    if (!rows.length) { L.push("No matching records in this data.", ""); continue; }
    L.push("| " + head.join(" | ") + " |", "|" + "---|".repeat(head.length));
    for (const x of rows) L.push("| " + row(x).map((v, i) => cell(head[i] === "Sources" ? cite(v) : v)).join(" | ") + " |");
    L.push("");
  }
  L.push(`## ${n}. Sources`, "", "Every award record cited above, with its public USAspending.gov page.", "");
  r.sources.forEach((s, i) => {
    L.push(`${i + 1}. ${s.piid} (${s.buyer || "buyer unknown"}; ${s.office || ""}) to ${s.recipient}, ` +
      `${money(s.dollars)} total obligated (award lifetime), latest action FY${s.fy}, NAICS ${s.naics}, set-aside ${s.set_aside || "not reported"}, ` +
      `performed in ${s.state || "?"}. ${s.url}`);
  });
  L.push("", `## ${n + 1}. Method and limits`, "");
  for (const k of (r.mode !== "firm" ? ["matched"] : []).concat(Object.keys(r.sections))) L.push(`- ${k}: ${M.method[k] || ""}`);
  L.push("- Each section is one read-only Cypher query over a Relate graph of the records; the same queries run in " +
    "the browser and the command line (`teaming report --format json` prints them with the results).",
  "- Dollars are each award's total obligated amount since it began (USAspending total_obligated_amount), so " +
    "awards that started before FY2024 bring their earlier years with them; the fiscal year is the year of the " +
    "award's latest action, and a fiscal-year filter selects awards by that latest action.",
  "- Limits: subaward reporting by primes is incomplete and lags; size and socioeconomic flags are as reported " +
    "on the award, not a current SAM.gov certification; coverage is the five states, FY2024-FY2026 and the eight " +
    "NAICS codes above. Confirm any firm's current status in SAM.gov before relying on it.", "");
  return L.join("\n");
}

// market.json keeps numeric-looking keys (NAICS codes) in an object, which JavaScript re-orders; keep the file's order.
export function prepare(market) {
  market.naics_order = ["541511", "541512", "541519", "518210", "541330", "541611", "541690", "561210"].filter((c) => c in market.vocab.naics);
  return market;
}
