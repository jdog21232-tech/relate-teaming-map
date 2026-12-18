// Market research tab: ask in plain English, check how the question was read, read the brief, export it with its sources.
// All figures come from web/research.js (the same Cypher as `teaming report`); this file only draws them.
import { openMarket, marketCounts, parse, report, blocks, summaryLines, toMarkdown, validateFilters, filterPrompt,
  orgAliases, money, prepare } from "./research.js?v=20261218c";

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const n0 = (x) => Number(x || 0).toLocaleString("en-US");
const pct = (a, b) => (b ? Math.round((100 * a) / b) + "%" : "n/a");
const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const SHOW = 8;  // table rows shown before "Show all"
const ERR_TITLE = { out_of_scope: "Outside what this tool answers", coverage: "Outside the data loaded here", unread: "We could not read that question" };
const EDITED = "Filters were changed by hand after the question was read.";
const FOCUS_ORDER = ["overview", "buyers", "winners", "set_asides", "small", "teaming"];

let M = null, db = null, current = null;

// ------------------------------------------------------------------ loading
function setBar(frac, text) {
  $("rs-bar").style.width = Math.round(Math.max(0, Math.min(1, frac)) * 100) + "%";
  if (text) $("rs-load-t").textContent = text;
}
async function fetchJson(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  if (!res.body || !res.body.getReader) return res.json();
  const reader = res.body.getReader(), parts = [];
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
    got += value.length;
    setBar(Math.min(0.3, (got / 4.6e6) * 0.3), `Downloading public award data (${(got / 1e6).toFixed(1)} MB)…`);
  }
  const buf = new Uint8Array(got);
  let at = 0;
  for (const p of parts) { buf.set(p, at); at += p.length; }
  return JSON.parse(new TextDecoder().decode(buf));
}
async function start() {
  const t0 = performance.now();
  try {
    M = prepare(await fetchJson("./data/market.json"));
    setBar(0.3, "Building the graph in this tab…");
    db = await openMarket(M, undefined, (what, done, total) => setBar(0.3 + 0.7 * (done / total),
      what === "ready" ? "Ready." : `Building the graph in this tab: ${n0(done)} of ${n0(total)} ${what === "links" ? "records and links" : "records"}…`));
    const c = marketCounts(db), s = ((performance.now() - t0) / 1000).toFixed(1);
    $("rs-load").hidden = true;
    $("rs-go").disabled = false;
    $("rs-badge").innerHTML = `<span class="live-dot" aria-hidden="true"></span>Ready in ${s} s &middot; ${n0(c.awards)} prime awards, ` +
      `${n0(c.nodes)} records, ${n0(c.rels)} links in this tab &middot; no server, no account &middot; USAspending.gov data as of Dec 1, 2026`;
    fillFilterForm();
    dispatchEvent(new Event("tm:market-ready"));
    const q = new URLSearchParams(location.search).get("q");
    if (q) { $("rs-q").value = q; await ask(q, { scroll: false }); }
  } catch (err) {
    $("rs-load").classList.add("err");
    $("rs-load-t").textContent = "Could not load the data: " + err.message +
      (location.protocol === "file:" ? " Open this page through a local web server: python3 -m http.server 8000 -d web" : "");
  }
}

// ------------------------------------------------------------------ filters <-> labels
const fyLabel = (f) => (!f.fy_from && !f.fy_to ? null : "Latest action in " + (!f.fy_to ? `FY${f.fy_from} or later` : !f.fy_from ? `FY${f.fy_to} or earlier`
  : f.fy_to === f.fy_from ? `FY${f.fy_from}` : `FY${f.fy_from}-FY${f.fy_to}`));
function orgName(label, code) { const o = M.names.orgs.find(([l, c]) => l === label && c === code); return o ? o[2] : code; }
function readFromFilters(f) {
  const V = M.vocab, read = [];
  if (f.states?.length) read.push({ kind: "states", label: "Performed in " + f.states.join(", ") });
  if (f.naics?.length) read.push({ kind: "naics", label: "NAICS " + f.naics.join(", ") });
  if (f.set_aside?.length) read.push({ kind: "set_aside", label: "Set-aside: " + f.set_aside.map((c) => V.set_asides[c] || c).join(", ") });
  if (f.agency) read.push({ kind: "agency", label: "Buyer: " + orgName("Agency", f.agency) });
  if (f.subagency) read.push({ kind: "agency", label: "Buyer: " + orgName("SubAgency", f.subagency) });
  const fy = fyLabel(f);
  if (fy) read.push({ kind: "fy", label: fy });
  if (f.words?.length) read.push({ kind: "words", label: "Description contains: " + f.words.join(" + ") });
  if (f.firm?.length && current?.firm_name) read.push({ kind: "firm", label: "Firm: " + current.firm_name });
  return read;
}
const DROP = { states: ["states"], naics: ["naics"], set_aside: ["set_aside"], agency: ["agency", "subagency"], fy: ["fy_from", "fy_to"],
  words: ["words"], firm: ["firm"] };
function modeFor(f, focus) {
  const market = Object.keys(f).filter((k) => k !== "firm");
  return f.firm && (!market.length || focus === "intros" || focus === "teaming") ? "firm" : "market";
}
function rebuilt(filters, focus, notes = []) {
  const f = {};
  for (const [k, v] of Object.entries(filters)) if (v !== undefined && v !== null && v !== "" && !(Array.isArray(v) && !v.length)) f[k] = v;
  const p = { question: current?.question || "", filters: f, focus, mode: modeFor(f, focus), read: [], notes, error: null,
    firm_name: f.firm ? current?.firm_name : undefined };
  p.read = readFromFilters(f);
  // keep the broad-code notes from the question while those codes / set-asides are still applied
  const V = M.vocab, kept = (current?.notes || []).filter((n) =>
    (f.naics?.length && Object.values(V.topic_notes).includes(n)) || (n === V.veteran_note && f.set_aside?.some((c) => c.startsWith("SDVOSB"))));
  p.notes = kept.filter((n) => !p.notes.includes(n)).concat(p.notes);
  if (!p.read.length) p.notes = p.notes.concat("No filter found, so the report covers every award in the data.");
  return p;
}

function fillFilterForm() {
  const V = M.vocab;
  const box = (name, val, label) => `<label class="ck"><input type="checkbox" name="${name}" value="${esc(val)}"><span>${label}</span></label>`;
  $("rf-naics").innerHTML = M.naics_order.map((c) => box("naics", c, `<b>${c}</b> ${esc(V.naics[c])}`)).join("");
  $("rf-states").innerHTML = Object.entries(V.states).map(([c, n]) => box("states", c, `<b>${c}</b> ${esc(n)}`)).join("");
  $("rf-sa").innerHTML = Object.entries(V.set_asides).filter(([c]) => c !== "NONE").map(([c, n]) => box("set_aside", c, esc(n))).join("");
  $("rf-orgs").innerHTML = M.names.orgs.map(([, , n]) => `<option value="${esc(n)}"></option>`).join("");
  $("rf-focus").innerHTML = FOCUS_ORDER.map((k) => `<option value="${k}">${esc(M.focus_titles[k])}</option>`).join("");
}
function syncFilterForm(p) {
  const f = p.filters || {};
  for (const el of $("rs-filters").querySelectorAll("input[type=checkbox]")) el.checked = (f[el.name] || []).includes(el.value);
  $("rf-buyer").value = f.agency ? orgName("Agency", f.agency) : f.subagency ? orgName("SubAgency", f.subagency) : "";
  $("rf-from").value = f.fy_from ? String(f.fy_from) : "";
  $("rf-to").value = f.fy_to ? String(f.fy_to) : "";
  $("rf-words").value = (f.words || []).join(" ");
  $("rf-focus").value = FOCUS_ORDER.includes(p.focus) ? p.focus : "overview";
}
function readFilterForm() {
  const f = {}, form = $("rs-filters");
  for (const k of ["naics", "states", "set_aside"]) f[k] = [...form.querySelectorAll(`input[name=${k}]:checked`)].map((x) => x.value);
  const buyer = $("rf-buyer").value.trim().toLowerCase();
  const notes = [];
  if (buyer) {
    const hit = M.names.orgs.find(([, , n]) => orgAliases(n).has(buyer)) || M.names.orgs.find(([, , n]) => n.toLowerCase().includes(buyer));
    if (hit) f[hit[0] === "Agency" ? "agency" : "subagency"] = hit[1];
    else notes.push(`No buyer named "${$("rf-buyer").value.trim()}" in this data, so the buyer filter was left off.`);
  }
  if ($("rf-from").value) f.fy_from = Number($("rf-from").value);
  if ($("rf-to").value) f.fy_to = Number($("rf-to").value);
  if (f.fy_from && f.fy_to && f.fy_from > f.fy_to) [f.fy_from, f.fy_to] = [f.fy_to, f.fy_from];
  f.words = ($("rf-words").value.toLowerCase().match(/[a-z0-9]+/g) || []).filter((w) => w.length >= 3 && !M.vocab.filler.includes(w));
  if (current?.filters?.firm) f.firm = current.filters.firm;
  return rebuilt(f, $("rf-focus").value, [EDITED].concat(notes));
}

// ------------------------------------------------------------------ asking
async function askModel(question) {
  const url = $("llm-url").value.trim().replace(/\/+$/, ""), model = $("llm-model").value.trim();
  if (!/^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/.test(url)) throw new Error("the address must be on this machine (127.0.0.1 or localhost)");
  $("llm-status").textContent = `Asking ${model} on ${url} to fill the filter form…`;
  const res = await fetch(url + "/api/chat", { method: "POST", headers: { "Content-Type": "application/json" }, signal: AbortSignal.timeout(90000),
    body: JSON.stringify({ model, stream: false, format: "json", think: false, options: { temperature: 0 },
      messages: [{ role: "system", content: filterPrompt(M) }, { role: "user", content: question }] }) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const text = (await res.json()).message?.content || "";
  const v = validateFilters(JSON.parse(text), M);
  $("llm-status").textContent = v ? `Read by ${model}; its picks were checked against the known codes and buyers.` : `${model} found no usable filter.`;
  return v;
}

async function ask(question, { scroll = true } = {}) {
  question = question.trim();
  if (!question || !db) return;
  current = null;
  let p = parse(question, M);
  if (p.error?.kind === "unread" && $("llm-on").checked) {
    $("rs-go").disabled = true;
    $("rs-go").firstElementChild.textContent = "Reading…";
    try {
      const v = await askModel(question);
      if (v) { current = { question, firm_name: null }; p = rebuilt(v.filters, v.focus || "overview",
        ["Read by your local model. Check the filters below; it only filled the form, the figures come from the records."]); p.question = question; }
    } catch (err) { $("llm-status").textContent = "Local model not reachable: " + err.message; }
    $("rs-go").disabled = false;
    $("rs-go").firstElementChild.textContent = "Run report";
  }
  const u = new URL(location.href);
  u.searchParams.set("q", question);
  u.hash = "research";
  history.replaceState(null, "", u);
  run(p, { scroll });
}

function run(p, { scroll = true } = {}) {
  const r = report(db, M, p);
  current = r;
  drawRead(r);
  if (r.error) {
    $("rs-out").hidden = true;
    const m = $("rs-msg");
    m.hidden = false;
    m.innerHTML = `<h2 class="rs-h"><span class="bar" aria-hidden="true"></span>${esc(ERR_TITLE[r.error.kind] || "No answer")}</h2>` +
      `<p>${esc(r.error.message)}</p>` + (r.error.kind === "out_of_scope"
        ? "<p class=\"rs-sub\">Teaming Map reports what the public award record shows. It does not forecast, price, or touch sensitive data.</p>" : "") +
      `<p class="rs-sub">Coverage: ${esc(M.coverage)}.</p>`;
    if (scroll) m.scrollIntoView({ behavior: reduced() ? "auto" : "smooth", block: "nearest" });
    return;
  }
  $("rs-msg").hidden = true;
  drawAnswer(r);
  $("rs-out").hidden = false;
  if (scroll) $("rs-read").scrollIntoView({ behavior: reduced() ? "auto" : "smooth", block: "start" });
}

// ------------------------------------------------------------------ drawing
function drawRead(r) {
  $("rs-read").hidden = false;
  const chips = r.read.map((c) => `<li class="rchip" data-kind="${esc(c.kind)}"><span>${esc(c.label)}</span>` +
    (r.error ? "" : `<button type="button" aria-label="Remove ${esc(c.label)}" title="Remove this filter">&times;</button>`) + "</li>");
  if (!r.error) chips.push(`<li class="rchip focus"><span>Focus: ${esc(r.mode === "firm" ? "Firm profile" : M.focus_titles[r.focus] || r.focus)}</span></li>`);
  $("rs-chips").innerHTML = chips.join("") || '<li class="rchip none"><span>No filters</span></li>';
  $("rs-notes").innerHTML = r.notes.map((n) => `<li>${esc(n)}</li>`).join("");
  $("rs-edit").hidden = !!r.error && r.error.kind !== "unread";
  syncFilterForm(r);
}

function lead(r) {
  const S = r.sections, top = (k) => (S[k] || [])[0];
  const s = (S.summary || [{}])[0] || {};
  if (r.mode === "firm") {
    const pr = S.prime || [], sf = S.subs_for || [], hi = S.hires || [];
    return `${r.firm_name}: prime awards from ${pr.length} buyer${pr.length === 1 ? "" : "s"}, subcontracts under ${sf.length} prime${sf.length === 1 ? "" : "s"}, ` +
      `and ${hi.length} subcontractor${hi.length === 1 ? "" : "s"} hired, in this data.`;
  }
  if (!s.awards) return M.empty;
  const b = top("buyers"), w = top("winners"), t = (S.subtotals || [{}])[0] || {};
  switch (r.focus) {
    case "buyers": return b ? `${b.name} (${b.parent}) buys the most: ${n0(b.awards)} awards, ${money(b.dollars)} obligated over their lifetimes, ${pct(b.dollars, s.dollars)} of the dollars matched.` : summaryLines(r)[0];
    case "winners": return w ? `${w.name} holds the most of this work: ${n0(w.awards)} prime awards, ${money(w.dollars)} lifetime obligated${w.small ? " (reported as a small business)" : ""}.` : summaryLines(r)[0];
    case "set_asides": return `A set-aside is reported on ${n0(s.set_aside_reported)} of ${n0(s.awards)} awards; ${n0(s.set_aside_awards)} of them used one.`;
    case "small": return `${n0((S.small || []).length)} small-business firms already do this work as prime or subcontractor; small primes hold ${pct(s.small_dollars || 0, s.dollars || 0)} of the dollars.`;
    case "teaming": { const x = top("teaming"); return `${n0(t.subawards)} subcontracts worth ${money(t.sub_dollars)} are reported under these awards` +
      (x ? `; the largest pairing is ${x.prime} to ${x.sub} (${money(x.dollars)}).` : "."); }
    default: return summaryLines(r)[0];
  }
}

function kpis(r) {
  const S = r.sections;
  if (r.mode === "firm") return [["Prime buyers", (S.prime || []).length], ["Primes it subs for", (S.subs_for || []).length],
    ["Subs it hires", (S.hires || []).length], ["Warm intros", (S.intros || []).length], ["Rivals", (S.rivals || []).length]];
  const s = (S.summary || [{}])[0] || {}, t = (S.subtotals || [{}])[0] || {};
  if (!s.awards) return [];
  return [["Prime awards", n0(s.awards)], ["Obligated (award lifetime)", money(s.dollars)], ["Buying sub-agencies", n0(s.buyers)], ["Prime firms", n0(s.primes)],
    ["Small-business share", pct(s.small_dollars || 0, s.dollars || 0)], ["Subcontracts", n0(t.subawards)]];
}

function drawAnswer(r) {
  const num = {};
  r.sources.forEach((s, i) => { num[s.key] = i + 1; });
  const cites = (keys) => (keys || []).filter((k) => k in num)
    .map((k) => `<a class="cite" href="#src-${num[k]}" aria-label="Source ${num[k]}">${num[k]}</a>`).join("");
  $("rs-answer-t").textContent = r.mode === "firm" ? `Firm profile: ${r.firm_name}` : M.focus_titles[r.focus] || "Market overview";
  $("rs-lead").textContent = lead(r);
  $("rs-kpis").innerHTML = kpis(r).map(([k, v]) => `<div class="kpi" role="listitem"><b>${esc(v)}</b><span>${esc(k)}</span></div>`).join("");
  $("rs-meta").textContent = `${r.sources.length} source record${r.sources.length === 1 ? "" : "s"} cited · ${Object.keys(r.cypher).length} read-only queries · ` +
    `answered in ${Math.max(1, Math.round(r.ms))} ms in this tab`;
  const empty = r.mode !== "firm" && !((r.sections.summary || [])[0] || {}).awards;
  let list = blocks(r, M);
  if (r.mode !== "firm") list = list.slice().sort((a, b) => (b[0] === r.focus) - (a[0] === r.focus));
  $("rs-sections").innerHTML = empty ? "" : list.map(([key, ttl, head, row]) => {
    const rows = r.sections[key] || [];
    const body = rows.length ? `<div class="tbl"><table><thead><tr>${head.map((h) => `<th scope="col">${esc(h)}</th>`).join("")}</tr></thead><tbody>` +
      rows.map((x, i) => `<tr${i >= SHOW ? ' class="more"' : ""}>` + row(x).map((v, j) => head[j] === "Sources"
        ? `<td class="srcs">${cites(v)}</td>` : `<td${typeof v === "number" ? ' class="n"' : ""}>${esc(typeof v === "number" ? n0(v) : v)}</td>`).join("") + "</tr>").join("") +
      "</tbody></table></div>" + (rows.length > SHOW ? `<button type="button" class="link-btn rs-all" aria-expanded="false">Show all ${rows.length} rows</button>` : "")
      : '<p class="empty">No matching records in this data.</p>';
    return `<section class="card rs-sec${key === r.focus ? " is-focus" : ""}" data-sec="${key}" aria-labelledby="sec-${key}">` +
      `<h3 id="sec-${key}">${esc(ttl)}<span class="cnt">${rows.length}</span></h3>${body}</section>`;
  }).join("");
  $("rs-src").hidden = !r.sources.length;
  $("rs-sources").innerHTML = r.sources.map((s, i) => `<li id="src-${i + 1}"><a href="${esc(s.url)}" target="_blank" rel="noopener"><b>${esc(s.piid)}</b></a> ` +
    `<span>${esc(s.recipient)}</span><span class="meta">${esc(money(s.dollars))} · FY${esc(s.fy)} · ${esc(s.buyer || "buyer unknown")}${s.office ? " / " + esc(s.office) : ""} · ` +
    `NAICS ${esc(s.naics)} · set-aside ${esc(s.set_aside || "not reported")} · performed in ${esc(s.state || "?")}</span></li>`).join("");
  const keys = (r.mode !== "firm" ? ["matched"] : []).concat(Object.keys(r.sections));
  $("rs-mlist").innerHTML = keys.map((k) => `<li><b>${esc(k)}</b> ${esc(M.method[k] || "")}</li>`).join("") +
    `<li><b>Data</b> USAspending.gov, pulled ${esc(r.data_as_of)}: ${esc(r.coverage)}.</li>` +
    "<li><b>Limits</b> Subaward reporting by primes is incomplete and lags; size and socioeconomic flags are as reported on the award, " +
    "not a current SAM.gov certification. Confirm any firm's status in SAM.gov before relying on it.</li>";
  $("rs-cypher").textContent = Object.entries(r.cypher).map(([k, c]) => `// ${k}\n${c.trim()}`).join("\n\n");
}

// ------------------------------------------------------------------ export
function download(name, text, type) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  document.body.append(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
}
const slug = (s) => (String(s || "custom").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "custom");
const today = () => new Date().toISOString().slice(0, 10);
function csv(r) {
  const num = {};
  r.sources.forEach((s, i) => { num[s.key] = i + 1; });
  const q = (v) => {
    let t = String(v ?? "");
    if (/^[=+\-@\t\r]/.test(t) && !/^-?\d+(\.\d+)?$/.test(t)) t = "'" + t; // a spreadsheet must not run a cell as a formula
    return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
  };
  const L = [];
  for (const [key, ttl, head, row] of blocks(r, M)) {
    L.push(q(ttl), head.map(q).join(","));
    for (const x of r.sections[key] || []) L.push(row(x).map((v, j) => q(head[j] === "Sources" ? (v || []).filter((k) => k in num).map((k) => `[${num[k]}]`).join(" ") : v)).join(","));
    L.push("");
  }
  L.push("Sources", "No.,Award,Recipient,Lifetime obligated,Latest action FY,Buyer,NAICS,Set-aside,State,USAspending URL");
  r.sources.forEach((s, i) => L.push([i + 1, s.piid, s.recipient, Math.round(s.dollars || 0), s.fy, s.buyer, s.naics, s.set_aside || "", s.state, s.url].map(q).join(",")));
  return L.join("\r\n");
}

// ------------------------------------------------------------------ events
$("rs-form").addEventListener("submit", (ev) => { ev.preventDefault(); ask($("rs-q").value); });
$("rs-samples").addEventListener("click", (ev) => {
  const b = ev.target.closest("button.chip");
  if (!b) return;
  $("rs-q").value = b.textContent;
  ask(b.textContent);
});
$("rs-chips").addEventListener("click", (ev) => {
  const b = ev.target.closest("button");
  if (!b || !current) return;
  const f = { ...current.filters };
  for (const k of DROP[b.closest("li").dataset.kind] || []) delete f[k];
  run(rebuilt(f, current.focus, [EDITED]), { scroll: false });
});
$("rs-edit").addEventListener("click", () => {
  const open = $("rs-filters").hidden;
  $("rs-filters").hidden = !open;
  $("rs-edit").setAttribute("aria-expanded", String(open));
  $("rs-edit").textContent = open ? "Hide filters" : "Edit filters";
  if (open) $("rs-filters").querySelector("input")?.focus();
});
$("rs-filters").addEventListener("submit", (ev) => {
  ev.preventDefault();
  if (!current) current = { question: $("rs-q").value.trim(), filters: {} };
  run(readFilterForm());
});
$("rf-clear").addEventListener("click", () => {
  for (const el of $("rs-filters").querySelectorAll("input[type=checkbox]")) el.checked = false;
  $("rf-buyer").value = $("rf-words").value = $("rf-from").value = $("rf-to").value = "";
});
$("rs-sections").addEventListener("click", (ev) => {
  const b = ev.target.closest(".rs-all");
  if (!b) return;
  const open = b.closest(".rs-sec").classList.toggle("all");
  b.setAttribute("aria-expanded", String(open));
  b.textContent = open ? "Show fewer" : `Show all ${b.closest(".rs-sec").querySelectorAll("tbody tr").length} rows`;
});
document.addEventListener("click", (ev) => {
  const a = ev.target.closest("a.cite");
  if (!a) return;
  ev.preventDefault();
  const li = document.querySelector(a.getAttribute("href"));
  if (!li) return;
  li.scrollIntoView({ behavior: reduced() ? "auto" : "smooth", block: "center" });
  li.classList.remove("flash"); void li.offsetWidth; li.classList.add("flash");
  li.querySelector("a")?.focus({ preventScroll: true });
});
$("rs-md").addEventListener("click", () => current && download(`market-brief-${slug(current.question)}-${today()}.md`, toMarkdown(current, M, today()), "text/markdown"));
$("rs-csv").addEventListener("click", () => current && download(`market-brief-${slug(current.question)}-${today()}.csv`, csv(current), "text/csv"));
$("rs-print").addEventListener("click", () => { $("rs-method").open = true; document.body.classList.add("print-rs"); window.print(); });
addEventListener("afterprint", () => document.body.classList.remove("print-rs"));
$("llm-on").addEventListener("change", () => {
  $("llm-status").textContent = $("llm-on").checked ? "On: used only when the built-in reader cannot read a question." : "Off. Nothing leaves this tab.";
});
document.addEventListener("keydown", (ev) => {
  if (ev.key !== "/" || ev.metaKey || ev.ctrlKey || ev.altKey || $("panel-research").hidden) return;
  const t = ev.target;
  if (t.closest && t.closest("input, textarea, select, [contenteditable]")) return;
  ev.preventDefault();
  $("rs-q").focus();
  $("rs-q").select();
});

start();
if ("serviceWorker" in navigator && location.protocol === "https:") navigator.serviceWorker.register("./sw.js").catch(() => {});
