// Teaming Map browser view: tabs, the question, the contract path, and the live graph of an answer.
import { openGraph, counts, departments, partners, path, graph, expand, PARTNERS, PATH } from "./graph.js";
import { createGraphView, caption, MAX_NODES } from "./graphview.js";

const $ = (id) => document.getElementById(id);
const money = (n) => (n == null ? "" : "$" + Math.round(n).toLocaleString("en-US"));
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const KIND = { Agency: "Department", SubAgency: "Sub-agency", Office: "Contracting office", Award: "Prime award",
  Subaward: "Subaward", Recipient: "Firm", Place: "State" };
let db, currentKey = null, graphKey = null;

// ---------------- tabs (state in the URL hash: #explore / #plan) ----------------
const TABS = ["explore", "plan"];
function moveInk() {
  const sel = document.querySelector('.tab[aria-selected="true"]');
  const ink = document.querySelector(".tab-ink");
  if (!sel || !ink) return;
  ink.style.width = sel.offsetWidth + "px";
  ink.style.transform = `translateX(${sel.offsetLeft - 4}px)`;
}
function showTab(name, { focus = false, scroll = false } = {}) {
  if (!TABS.includes(name)) name = "explore";
  for (const t of TABS) {
    const on = t === name;
    const tab = $("tab-" + t);
    tab.setAttribute("aria-selected", String(on));
    tab.tabIndex = on ? 0 : -1;
    $("panel-" + t).hidden = !on;
  }
  moveInk();
  if (name === "plan") animateBars();
  if (name === "explore" && $("graph-box").open && graphKey !== currentKey && currentKey) showGraph(currentKey);
  if (scroll) $("panels").scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  if (focus) $("tab-" + name).focus();
}
function setHash(name) {
  if (location.hash !== "#" + name) history.pushState(null, "", "#" + name);
}
for (const t of TABS) {
  $("tab-" + t).addEventListener("click", () => { setHash(t); showTab(t); });
  $("tab-" + t).addEventListener("keydown", (ev) => {
    const i = TABS.indexOf(t);
    const j = ev.key === "ArrowRight" ? (i + 1) % TABS.length : ev.key === "ArrowLeft" ? (i + TABS.length - 1) % TABS.length : -1;
    if (j >= 0) { ev.preventDefault(); setHash(TABS[j]); showTab(TABS[j], { focus: true }); }
  });
}
for (const a of document.querySelectorAll("[data-goto]")) {
  a.addEventListener("click", (ev) => { ev.preventDefault(); setHash(a.dataset.goto); showTab(a.dataset.goto, { scroll: !a.classList.contains("brand") }); });
}
addEventListener("popstate", () => showTab(location.hash.slice(1)));
addEventListener("resize", moveInk);
document.fonts?.ready.then(moveInk);
showTab(location.hash.slice(1));

let barsDone = false;
function animateBars() {
  if (barsDone) return;
  barsDone = true;
  const io = new IntersectionObserver((es) => {
    for (const e of es) if (e.isIntersecting) { e.target.classList.add("in"); io.unobserve(e.target); }
  }, { threshold: 0.25 });
  for (const b of document.querySelectorAll(".plan .bars")) io.observe(b);
}

// ---------------- the question and its path ----------------
function showPath(key) {
  currentKey = key;
  const p = path(db, key);
  const flags = [p.woman_owned && "woman-owned", p.veteran_owned && "veteran-owned", p.small_business && "small business"].filter(Boolean);
  const steps = [
    ["Agency", "Department", p.agency, ""],
    ["SubAgency", "Sub-agency", p.subagency, ""],
    ["Office", "Contracting office", p.office, ""],
    ["Award", "Prime award", p.piid, `${p.prime} · ${money(p.obligated)} obligated`],
    ["Subaward", "Subaward", p.number, `${money(p.amount)} · FY${p.fy}`],
    ["Recipient", "Subcontractor", p.sub, [`based in ${p.home.join(", ")}`, ...flags].join(" · ")],
  ];
  const edges = ["PART_OF", "PART_OF", "AWARDED_BY", "HAS_SUBAWARD", "SUBAWARDED_TO"];
  $("chain").innerHTML = steps.map(([label, kind, name, sub], i) =>
    `<li class="node${i === steps.length - 1 ? " focal" : ""}"><span class="kind"><i class="k-${label}"></i>${kind}</span>` +
    `<span class="name">${esc(name)}</span>${sub ? `<span class="sub">${esc(sub)}</span>` : ""}</li>` +
    (i < edges.length ? `<li class="edge" aria-hidden="true"><span>${edges[i]}</span></li>` : "")).join("");
  $("proof").innerHTML = `${p.hops} relationships in the graph. Check the prime award on ` +
    `<a href="${esc(p.url)}" target="_blank" rel="noopener">USAspending.gov</a>.`;
  $("cypher").textContent = PARTNERS.trim() + "\n\n// then, for the chosen answer:\n" + PATH.trim();
  if ($("graph-box").open && !$("panel-explore").hidden) showGraph(key);
}

function ask() {
  const t0 = performance.now();
  const rows = partners(db, $("state").value, $("agency").value);
  const ms = performance.now() - t0;
  if (!rows.length) {
    $("answers").innerHTML = '<li class="empty">No subcontracts to firms in that state on that department\'s awards.</li>';
    $("chain").innerHTML = '<li class="empty">No path to show.</li>';
    $("proof").textContent = "";
    currentKey = null;
  } else {
    $("answers").innerHTML = rows.map((r, i) =>
      `<li><button type="button" data-key="${esc(r.example)}" aria-pressed="${i === 0}">` +
      `<span class="pair">${esc(r.prime)} <span class="arrow">&rarr;</span> ${esc(r.sub)}</span>` +
      `<span class="meta">${r.subawards} subaward${r.subawards === 1 ? "" : "s"} · ${money(r.dollars)}</span></button></li>`).join("");
    showPath(rows[0].example);
  }
  $("status").textContent = $("status").dataset.base + ` · last query ${ms.toFixed(0)} ms, ${rows.length} answers`;
}

$("answers").addEventListener("click", (ev) => {
  const b = ev.target.closest("button[data-key]");
  if (!b) return;
  for (const x of $("answers").querySelectorAll("button")) x.setAttribute("aria-pressed", String(x === b));
  showPath(b.dataset.key);
});
$("state").addEventListener("change", ask);
$("agency").addEventListener("change", ask);

// ---------------- the live graph ----------------
const tip = $("gv-tip");
const view = createGraphView($("gv-stage"), {
  onSelect: showSide,
  onExpand: doExpand,
  onHover(n, ev) {
    if (!n) { tip.hidden = true; return; }
    const stage = $("gv-stage").getBoundingClientRect();
    const r = ev ? { x: ev.clientX, y: ev.clientY } : (() => { const b = n.g.getBoundingClientRect(); return { x: b.right, y: b.top }; })();
    tip.innerHTML = `<b>${KIND[n.label]}</b>${esc(caption(n))}` + summary(n).map((s) => `<br>${esc(s)}`).join("");
    tip.hidden = false;
    const x = Math.min(r.x - stage.left + 14, stage.width - 270), y = Math.max(8, r.y - stage.top - 10);
    tip.style.left = Math.max(8, x) + "px"; tip.style.top = y + "px";
  },
});
$("gv-in").addEventListener("click", () => view.zoom(1.3));
$("gv-out").addEventListener("click", () => view.zoom(1 / 1.3));
$("gv-fit").addEventListener("click", () => view.fit());

function summary(n) {
  const p = n.props;
  switch (n.label) {
    case "Award": return [p.obligated != null && `${money(p.obligated)} obligated`].filter(Boolean);
    case "Subaward": return [p.amount != null && money(p.amount), p.fy && `FY${p.fy}`].filter(Boolean);
    case "Recipient": return [p.uei && `UEI ${p.uei}`, p.small_business && "small business"].filter(Boolean);
    default: return [p.key && `code ${p.key}`].filter(Boolean);
  }
}

const expanded = new Set();
function showSide(n) {
  if (!n) {
    $("side").innerHTML = '<p class="note">Click any node to see its properties here, then expand its neighbours with a live Cypher query.</p>';
    return;
  }
  const rows = Object.entries(n.props).filter(([k]) => k !== "stub").map(([k, v]) => {
    let val = esc(v);
    if (k === "url") val = `<a href="${esc(v)}" target="_blank" rel="noopener">USAspending.gov</a>`;
    else if (k === "obligated" || k === "amount") val = esc(money(v));
    else if (typeof v === "boolean") val = v ? "yes" : "no";
    return `<dt>${esc(k)}</dt><dd>${val}</dd>`;
  }).join("");
  const done = expanded.has(n.id);
  $("side").innerHTML = `<span class="kind"><i class="k-${n.label}"></i>${KIND[n.label]} &middot; :${n.label}</span>` +
    `<h4>${esc(caption(n))}</h4><dl class="props">${rows}</dl>` +
    `<p class="note">${view.degreeShown(n.id)} relationship${view.degreeShown(n.id) === 1 ? "" : "s"} drawn for this node.</p>` +
    `<button type="button" class="btn btn-gold" id="gv-expand-btn"${done ? " disabled" : ""}>${done ? "Neighbours expanded" : "Expand neighbours"}</button>` +
    `<p class="note" id="gv-expand-note"></p>`;
  $("gv-expand-btn").addEventListener("click", () => doExpand(n));
}

function doExpand(n) {
  if (expanded.has(n.id)) return;
  const r = expand(db, n.label, n.props.key);
  expanded.add(n.id);
  const before = view.size;
  const { added, skipped } = view.add([...r.nodes.values()], [...r.rels.values()], n.id);
  $("gv-expand").textContent = `${r.cypher}\n\n// $key = "${n.props.key}"\n// ${r.rows} rows in ${r.ms.toFixed(1)} ms · ${added} new nodes`;
  updateMeta();
  if (skipped) showCap(`Showing ${MAX_NODES} nodes; ${skipped} more neighbour${skipped === 1 ? "" : "s"} were left out to keep the view readable.`);
  view.select(n.id);
  const note = $("gv-expand-note");
  if (note) {
    note.textContent = `Live Cypher: ${r.rows} rows in ${r.ms.toFixed(1)} ms, ${added} new node${added === 1 ? "" : "s"} (${before} → ${view.size}).` +
      (r.capped ? ` The query stopped at its LIMIT, so this node has more neighbours.` : "");
    note.className = "note" + (r.capped ? " warn" : "");
  }
}

let lastGraph = null;
function showCap(text) { $("gv-cap").textContent = text; $("gv-cap").hidden = !text; }
function updateMeta() {
  if (!lastGraph) return;
  $("gv-meta").innerHTML = `Graph query: <b>${lastGraph.rows} rows</b> in <b>${lastGraph.ms.toFixed(1)} ms</b> &middot; ` +
    `drawing <b>${view.size} nodes</b> and <b>${view.relCount} relationships</b>` + (expanded.size ? ` after ${expanded.size} expand${expanded.size === 1 ? "" : "s"}` : "");
  $("gv-sum").textContent = `${view.size} nodes · ${lastGraph.ms.toFixed(0)} ms`;
}

function showGraph(key) {
  graphKey = key;
  const g = graph(db, key);
  lastGraph = g;
  expanded.clear();
  const { skipped } = view.reset([...g.nodes.values()], [...g.rels.values()], g.pathIds);
  showCap(skipped ? `Showing ${MAX_NODES} nodes; ${skipped} more were left out to keep the view readable.` : "");
  $("gv-cypher").textContent = g.cypher + `\n\n// $key = "${key}"`;
  $("gv-expand").textContent = "No node expanded yet.";
  updateMeta();
  showSide(null);
}

$("graph-box").addEventListener("toggle", () => {
  if ($("graph-box").open && currentKey && graphKey !== currentKey) showGraph(currentKey);
});
if (matchMedia("(min-width: 940px)").matches) $("graph-box").open = true;

// ---------------- start ----------------
try {
  const t0 = performance.now();
  const slice = await (await fetch("./data/slice.json")).json();
  db = await openGraph(slice);
  const c = counts(db);
  const ms = performance.now() - t0;
  $("status").dataset.base = `Relate 1.5.0 (WASM) · ${c.nodes.toLocaleString()} nodes, ${c.rels.toLocaleString()} relationships loaded in ${ms.toFixed(0)} ms`;
  $("hs-nodes").textContent = c.nodes.toLocaleString("en-US");
  $("hs-rels").textContent = c.rels.toLocaleString("en-US");
  $("hs-ms").textContent = ` (${(ms / 1000).toFixed(1)} s)`;
  for (const d of departments(db)) $("agency").insertAdjacentHTML("beforeend", `<option value="${esc(d.code)}">${esc(d.name)}</option>`);
  $("state").disabled = $("agency").disabled = false;
  ask();
} catch (err) {
  $("status").className = "status err";
  $("status").textContent = "Could not start: " + err.message +
    (location.protocol === "file:" ? " Open this page through a local web server: python3 -m http.server 8000 -d web" : "");
}
