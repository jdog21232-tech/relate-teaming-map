// Teaming Map browser view: tabs, the question, the contract path (in the list and in the hero map), and the live graph.
import { openGraph, counts, departments, partners, path, graph, expand, network, PARTNERS, PATH, WARM_INTROS, RIVALS, FAMILY, DERIVE } from "./graph.js?v=20261202c";
import { createGraphView, caption, short, MAX_NODES } from "./graphview.js?v=20261202c";

const $ = (id) => document.getElementById(id);
const money = (n) => (n == null ? "" : "$" + Math.round(n).toLocaleString("en-US"));
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* private mode: fine */ } },
};
const KIND = { Agency: "Department", SubAgency: "Sub-agency", Office: "Contracting office", Award: "Prime award",
  Subaward: "Subaward", Recipient: "Firm", Place: "State" };
let db, currentKey = null, graphKey = null, lastGraph = null;

// ---------------- tabs (state in the URL hash: #explore / #plan) ----------------
const TABS = ["explore", "plan"];
function moveInk() {
  const sel = document.querySelector('.tab[aria-selected="true"]');
  const ink = document.querySelector(".tab-ink");
  if (!sel || !ink) return;
  ink.style.width = sel.offsetWidth + "px";
  ink.style.transform = `translateX(${sel.offsetLeft - 4}px)`;
}
function showTab(name, { focus = false, target = null } = {}) {
  if (!TABS.includes(name)) name = "explore";
  const changed = $("panel-" + name).hidden;
  for (const t of TABS) {
    const on = t === name;
    $("tab-" + t).setAttribute("aria-selected", String(on));
    $("tab-" + t).tabIndex = on ? 0 : -1;
    $("panel-" + t).hidden = !on;
  }
  // the hero (title + live map) belongs to Explore; The plan starts right at its content
  document.querySelector(".hero").hidden = name !== "explore";
  if (name !== "explore") $("map-toast").hidden = true;
  moveInk();
  if (name === "plan") animateBars();
  if (name === "explore" && $("graph-box").open && currentKey && graphKey !== currentKey) showGraph(currentKey);
  // a tab switch starts at the top of the new tab (unless a link asked for a section)
  if (!target && changed) window.scrollTo({ top: 0, behavior: "auto" });
  if (target && $(target)) {
    let el = $(target);
    if (el.tagName === "DETAILS") el.open = true;
    const fold = el.closest("details"); if (fold) fold.open = true;  // a heading inside a collapsed section
    if (el.getAttribute("role") === "tab") { selectSeg(el); el = el.closest(".card") || el; }
    el.scrollIntoView({ behavior: reduced() ? "auto" : "smooth", block: "start" });
  }
  if (focus) $("tab-" + name).focus();
}
function setHash(name) { if (location.hash !== "#" + name) history.pushState(null, "", "#" + name); }
for (const t of TABS) {
  $("tab-" + t).addEventListener("click", () => { setHash(t); showTab(t); });
  $("tab-" + t).addEventListener("keydown", (ev) => {
    const i = TABS.indexOf(t);
    const j = ev.key === "ArrowRight" ? (i + 1) % TABS.length : ev.key === "ArrowLeft" ? (i + TABS.length - 1) % TABS.length : -1;
    if (j >= 0) { ev.preventDefault(); setHash(TABS[j]); showTab(TABS[j], { focus: true }); }
  });
}
document.addEventListener("click", (ev) => {
  const a = ev.target.closest("[data-goto]");
  if (!a) return;
  ev.preventDefault();
  setHash(a.dataset.goto);
  showTab(a.dataset.goto, { target: a.dataset.target || null });
});
addEventListener("popstate", () => showTab(location.hash.slice(1)));
addEventListener("resize", moveInk);
document.fonts?.ready.then(moveInk);

let barsDone = false;
function animateBars() {
  if (barsDone) return;
  barsDone = true;
  const io = new IntersectionObserver((es) => {
    for (const e of es) if (e.isIntersecting) { e.target.classList.add("in"); io.unobserve(e.target); }
  }, { threshold: 0.25 });
  for (const b of document.querySelectorAll(".plan .bars")) io.observe(b);
}

// ---------------- light / dark theme (default follows the OS; the toggle overrides and is remembered) ----------------
const darkMq = matchMedia("(prefers-color-scheme: dark)");
const themeNow = () => document.documentElement.dataset.theme || (darkMq.matches ? "dark" : "light");
function syncThemeBtn() {
  const dark = themeNow() === "dark";
  const b = $("theme-btn");
  b.setAttribute("aria-pressed", String(dark));
  b.setAttribute("aria-label", dark ? "Dark mode on. Switch to light mode" : "Light mode on. Switch to dark mode");
  b.title = dark ? "Switch to light mode" : "Switch to dark mode";
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", dark ? "#143d2b" : "#f4f8f5");
}
$("theme-btn").addEventListener("click", () => {
  const next = themeNow() === "dark" ? "light" : "dark";
  document.documentElement.dataset.theme = next;
  store.set("tm.theme", next);
  syncThemeBtn();
});
darkMq.addEventListener?.("change", syncThemeBtn);
syncThemeBtn();

// ---------------- details that are open from tablet up and collapsible on phones ----------------
const wide = matchMedia("(min-width: 768px)");
function syncDskOpen() { for (const d of document.querySelectorAll("details.dsk-open")) d.open = wide.matches; }
wide.addEventListener?.("change", syncDskOpen);
syncDskOpen();

// ---------------- segmented tabs (problem / who / answer) ----------------
function selectSeg(btn, focus = false) {
  const list = btn.closest('[role="tablist"]');
  for (const b of list.querySelectorAll('[role="tab"]')) {
    const on = b === btn;
    b.setAttribute("aria-selected", String(on));
    b.tabIndex = on ? 0 : -1;
    $(b.getAttribute("aria-controls")).hidden = !on;
  }
  if (focus) btn.focus();
}
for (const list of document.querySelectorAll(".seg")) {
  const tabs = [...list.querySelectorAll('[role="tab"]')];
  list.addEventListener("click", (ev) => { const b = ev.target.closest('[role="tab"]'); if (b) selectSeg(b); });
  list.addEventListener("keydown", (ev) => {
    const i = tabs.indexOf(document.activeElement);
    if (i < 0) return;
    const j = ev.key === "ArrowRight" ? (i + 1) % tabs.length : ev.key === "ArrowLeft" ? (i + tabs.length - 1) % tabs.length
      : ev.key === "Home" ? 0 : ev.key === "End" ? tabs.length - 1 : -1;
    if (j >= 0) { ev.preventDefault(); selectSeg(tabs[j], true); }
  });
}

// ---------------- sticky chip nav: mark the section in view ----------------
const tocLinks = [...document.querySelectorAll("#toc a[data-target]")];
const tocIo = new IntersectionObserver((es) => {
  for (const e of es) {
    if (!e.isIntersecting) continue;
    for (const a of tocLinks) {
      const on = a.dataset.target === e.target.dataset.toc;
      a.classList.toggle("on", on);
      if (on) { a.setAttribute("aria-current", "true"); const t = $("toc"); if (a.offsetLeft < t.scrollLeft || a.offsetLeft + a.offsetWidth > t.scrollLeft + t.clientWidth) t.scrollLeft = a.offsetLeft - 16; } else a.removeAttribute("aria-current");
    }
  }
}, { rootMargin: "-30% 0px -60% 0px" });
for (const a of tocLinks) { const h = $(a.dataset.target); if (h) { const sec = h.closest("section") || h; sec.dataset.toc = a.dataset.target; tocIo.observe(sec); } }

// ---------------- collapsible question section (remembered) ----------------
const askBox = $("ask-box");
if (store.get("tm.askOpen") === "0") askBox.open = false;
askBox.addEventListener("toggle", () => store.set("tm.askOpen", askBox.open ? "1" : "0"));

// ---------------- hero map: the selected answer's path ----------------
const SVGNS = "http://www.w3.org/2000/svg";
const HM = [
  { x: 64, y: 70, kind: "Department", lx: 66, ly: 104, a: "middle", max: 16 },
  { x: 236, y: 44, kind: "Sub-agency", lx: 236, ly: 78, a: "middle", max: 18 },
  { x: 404, y: 104, kind: "Office", lx: 404, ly: 138, a: "middle", max: 16 },
  { x: 292, y: 206, kind: "Prime award", lx: 314, ly: 198, a: "start", max: 20 },
  { x: 118, y: 286, kind: "Subaward", lx: 118, ly: 320, a: "middle", max: 18 },
  { x: 338, y: 350, kind: "Subcontractor", lx: 338, ly: 322, a: "middle", max: 22, nameBelow: 384 },
];
const hmNodes = HM.map((d, i) => {
  const g = document.createElementNS(SVGNS, "g");
  g.setAttribute("class", "hm-node" + (i === 5 ? " end" : ""));
  g.setAttribute("tabindex", "0");
  g.setAttribute("role", "button");
  g.dataset.i = i;
  const r = i === 5 ? 15 : 12;
  g.innerHTML = `<title></title><circle class="ring" cx="${d.x}" cy="${d.y}" r="${r + 6}"/><circle class="c" cx="${d.x}" cy="${d.y}" r="${r}"/>` +
    `<g class="hm-labels"><text class="hm-kind" x="${d.lx}" y="${d.ly}" text-anchor="${d.a}"></text>` +
    `<text class="hm-name" x="${d.lx}" y="${d.nameBelow || d.ly + 17}" text-anchor="${d.a}"></text>` +
    `<text class="hm-detail" x="${d.lx}" y="${d.ly + 32}" text-anchor="${d.a}"></text></g>`;
  $("hm-nodes").append(g);
  g.addEventListener("click", () => highlight(i, "map"));
  g.addEventListener("keydown", (ev) => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); highlight(i, "map"); } });
  return g;
});
HM.forEach((d, i) => queueMicrotask(() => setHm(i, d.kind, "…", "", d.kind)));
function setHm(i, kind, name, detail, full) {
  const g = hmNodes[i], d = HM[i];
  g.querySelector(".hm-kind").textContent = kind.toUpperCase();
  g.querySelector(".hm-name").textContent = short(name || "", d.max);
  g.querySelector(".hm-detail").textContent = detail ? short(detail, d.max + 2) : "";
  g.querySelector("title").textContent = full;
  g.setAttribute("aria-label", full);
}
function drawHeroMap(p) {
  const svg = $("hm-svg");
  svg.classList.add("swap");
  setTimeout(() => {
    const flags = [p.small_business && "small business", p.woman_owned && "woman-owned", p.veteran_owned && "veteran-owned"].filter(Boolean);
    const dept = (x) => String(x).replace(/^Department of /, "Dept. of ");
    setHm(0, "Department", dept(p.agency), "", `Department: ${p.agency}`);
    setHm(1, "Sub-agency", dept(p.subagency), "", `Sub-agency: ${p.subagency}`);
    setHm(2, "Office", p.office, "", `Contracting office: ${p.office}`);
    setHm(3, "Prime award", p.prime, p.piid, `Prime award ${p.piid} to ${p.prime}, ${money(p.obligated)} obligated`);
    setHm(4, "Subaward", `FY${p.fy} · ${money(p.amount)}`, "", `Subaward ${p.number}: ${money(p.amount)}, FY${p.fy}`);
    setHm(5, `Subcontractor · ${p.home.join(", ")}`, p.sub, "", `Subcontractor: ${p.sub}, based in ${p.home.join(", ")}${flags.length ? " (" + flags.join(", ") + ")" : ""}`);
    $("hm-title").textContent = `Contract path: ${p.agency} to ${p.sub}`;
    svg.classList.remove("swap");
    const draw = $("hm-draw");
    draw.classList.remove("run");
    void draw.getBoundingClientRect();
    draw.classList.add("run");
  }, reduced() ? 0 : 180);
}
// One step of the path, highlighted in the list, the hero map and (if open) the graph.
function highlight(i, from) {
  const same = hmNodes[i].classList.contains("hi");
  hmNodes.forEach((g, j) => g.classList.toggle("hi", !same && j === i));
  [...$("hm-edges").children].forEach((e, j) => e.classList.toggle("hi", !same && j === i - 1));
  for (const b of $("chain").querySelectorAll("button.node")) b.classList.toggle("hi", !same && Number(b.dataset.i) === i);
  if (from === "map" && !same) $("chain").querySelector(`button.node[data-i="${i}"]`)?.focus({ preventScroll: true });
  if (!same && lastGraph && graphKey === currentKey && $("graph-box").open) view.select(lastGraph.pathIds[i]);
}
// If the hero map is off screen when the answer changes, offer a one-tap way back to it.
let mapVisible = true, toastTimer = 0;
new IntersectionObserver(([e]) => { mapVisible = e.intersectionRatio > 0.35; if (mapVisible) $("map-toast").hidden = true; }, { threshold: [0, 0.35, 1] })
  .observe($("hero-map"));
$("map-toast").addEventListener("click", () => {
  $("map-toast").hidden = true;
  $("hero-map").scrollIntoView({ behavior: reduced() ? "auto" : "smooth", block: "center" });
});
function nudgeToMap() {
  if (mapVisible) return;
  $("map-toast").hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $("map-toast").hidden = true; }, 6000);
}

// ---------------- the question and its path ----------------
function showPath(key, { user = false } = {}) {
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
    `<li><button type="button" class="node${i === steps.length - 1 ? " focal" : ""}" data-i="${i}" title="Highlight this step in the map">` +
    `<span class="kind"><i class="k-${label}"></i>${kind}</span><span class="name">${esc(name)}</span>${sub ? `<span class="sub">${esc(sub)}</span>` : ""}</button></li>` +
    (i < edges.length ? `<li class="edge" aria-hidden="true">${edges[i]}</li>` : "")).join("");
  $("proof").innerHTML = `<a class="btn btn-gold btn-sm contract-link" href="${esc(p.url)}" target="_blank" rel="noopener">` +
    `Open contract ${esc(p.piid)} on USAspending.gov <span aria-hidden="true">&#8599;</span></a>` +
    `<span class="proof-note">${p.hops} relationships in the graph. The contract page lists this subaward under &ldquo;Sub-Awards&rdquo;.</span>`;
  $("cypher").textContent = PARTNERS.trim() + "\n\n// then, for the chosen answer:\n" + PATH.trim();
  drawHeroMap(p);
  showNetwork(p);
  hmNodes.forEach((g) => g.classList.remove("hi"));
  [...$("hm-edges").children].forEach((e) => e.classList.remove("hi"));
  if (user) nudgeToMap();
  if ($("graph-box").open && !$("panel-explore").hidden) showGraph(key);
}
$("chain").addEventListener("click", (ev) => {
  const b = ev.target.closest("button.node");
  if (b) highlight(Number(b.dataset.i), "list");
});

// ---------------- the teaming network around the selected answer ----------------
// When the selected answer has nothing to show in a list, point to the nearest answer in the list that does.
function suggest(kind) {
  for (const btn of $("answers").querySelectorAll("button[data-key]")) {
    if (btn.dataset.key === currentKey) continue;
    const q = path(db, btn.dataset.key), n = network(db, q.sub_key, q.prime_key);
    if ((kind === "intros" ? n.intros : kind === "rivals" ? n.rivals : n.family).length)
      return ` <button type="button" class="link-btn" data-pick="${esc(btn.dataset.key)}">See ${esc(kind === "family" ? q.prime : q.sub)} instead</button>`;
  }
  return "";
}
$("net-box").addEventListener("click", (ev) => {
  const b = ev.target.closest("[data-pick]");
  if (!b) return;
  const ans = $("answers").querySelector(`button[data-key="${CSS.escape(b.dataset.pick)}"]`);
  const tab = b.closest(".seg-panel")?.id;
  if (ans) ans.click();
  const t = tab && document.querySelector(`[aria-controls="${tab}"]`);
  if (t) selectSeg(t);
  $("net-box").scrollIntoView({ behavior: reduced() ? "auto" : "smooth", block: "start" });
});
const chainHtml = (names) => `<span class="net-path">${names.map((n) => `<span>${esc(n)}</span>`).join('<i aria-hidden="true">&rarr;</i>')}</span>`;
function showNetwork(p) {
  const t0 = performance.now();
  const n = network(db, p.sub_key, p.prime_key);
  const ms = performance.now() - t0;
  $("net-for").textContent = `for ${p.sub} · ${ms.toFixed(0)} ms`;
  $("nq-1").innerHTML = `Primes <b>${esc(p.sub)}</b> has never worked for, reachable through one shared partner. Ask the partner for an introduction.`;
  $("nl-1").innerHTML = n.intros.length ? n.intros.map((r) =>
    `<li><div class="net-top"><b>${esc(r.name)}</b><span class="meta">${r.introducers} possible introducer${r.introducers === 1 ? "" : "s"}</span></div>` +
    `<p class="net-ask">Ask <span class="hl">${esc(r.peer)}</span>: it subs for ${esc(r.mine)}, like you, and for ${esc(r.name.replace(/\.$/, ""))}.</p></li>`).join("")
    : `<li class="empty">No warm introductions: ${esc(p.sub)}'s primes share no other subcontractors.${suggest("intros")}</li>`;
  $("nq-2").innerHTML = `Firms that sub to the same primes as <b>${esc(p.sub)}</b>: competition for the next subcontract, or partners for a joint bid.`;
  $("nl-2").innerHTML = n.rivals.length ? n.rivals.map((r) =>
    `<li><div class="net-top"><b>${esc(r.name)}</b><span class="meta">${r.shared} shared prime${r.shared === 1 ? "" : "s"}</span></div>` +
    chainHtml([p.sub, r.primes[0], r.name]) + "</li>").join("")
    : `<li class="empty">No other firm subs to the same primes.${suggest("rivals")}</li>`;
  const fam = n.family;
  $("nq-3").innerHTML = fam.length
    ? `<b>${esc(p.prime)}</b> belongs to the <b>${esc(fam[0].family)}</b> family: ${fam[0].members} business units here file separately (the other ${fam.length} below). One relationship can open doors at all of them.`
    : `<b>${esc(p.prime)}</b> has no other business units in this slice.`;
  $("nl-3").innerHTML = fam.length ? fam.map((r) =>
    `<li><div class="net-top"><b>${esc(r.name)}</b><span class="meta">${esc([r.city, r.state].filter(Boolean).join(", "))}</span></div>` +
    `<p class="net-ask">${r.awards} prime award${r.awards === 1 ? "" : "s"} · subs to ${r.partners} firm${r.partners === 1 ? "" : "s"}</p></li>`).join("")
    : `<li class="empty">No corporate family on file for this prime.${suggest("family")}</li>`;
  $("net-cypher").textContent = "// built once, right after the slice loads:\n" + DERIVE.TEAMED_WITH.trim() + "\n\n" + DERIVE.Family.trim() +
    "\n\n// warm intros (key = the subcontractor):" + WARM_INTROS + "\n\n// rivals:" + RIVALS + "\n\n// prime's family (key = the prime):" + FAMILY;
}

function ask() {
  const t0 = performance.now();
  const rows = partners(db, $("state").value, $("agency").value);
  const ms = performance.now() - t0;
  $("hs-q").textContent = ms.toFixed(0);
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
  const more = $("ans-more"), list = $("answers");
  list.classList.add("clip");
  more.hidden = rows.length <= 5;
  more.textContent = `Show all ${rows.length} answers`;
  more.setAttribute("aria-expanded", "false");
  $("status").textContent = $("status").dataset.base + ` · last query ${ms.toFixed(0)} ms, ${rows.length} answers`;
}
$("answers").addEventListener("click", (ev) => {
  const b = ev.target.closest("button[data-key]");
  if (!b) return;
  for (const x of $("answers").querySelectorAll("button")) x.setAttribute("aria-pressed", String(x === b));
  showPath(b.dataset.key, { user: true });
});
$("ans-more").addEventListener("click", () => {
  const list = $("answers"), open = list.classList.toggle("clip") === false;
  $("ans-more").textContent = open ? "Show fewer" : `Show all ${list.children.length} answers`;
  $("ans-more").setAttribute("aria-expanded", String(open));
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
$("gv-focus").addEventListener("click", () => view.focusPath());
$("gv-fit").addEventListener("click", () => view.fitAll());
let lastW = 0;
addEventListener("resize", () => {
  const w = $("gv-stage").clientWidth;
  if (lastGraph && w && Math.abs(w - lastW) > 80) { lastW = w; view.relayout(); }
});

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
  const done = expanded.has(n.id), deg = view.degreeShown(n.id);
  $("side").innerHTML = `<span class="kind"><i class="k-${n.label}"></i>${KIND[n.label]} &middot; :${n.label}</span>` +
    `<h4>${esc(caption(n))}</h4><dl class="props">${rows}</dl>` +
    `<p class="note">${deg} relationship${deg === 1 ? "" : "s"} drawn for this node.</p>` +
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
  if (skipped) showCap(`Showing ${MAX_NODES} nodes; ${skipped} more neighbour${skipped === 1 ? " was" : "s were"} left out to keep the view readable.`);
  view.select(n.id);
  const note = $("gv-expand-note");
  if (note) {
    note.textContent = `Live Cypher: ${r.rows} rows in ${r.ms.toFixed(1)} ms, ${added} new node${added === 1 ? "" : "s"} (${before} → ${view.size}).` +
      (r.capped ? " The query stopped at its LIMIT, so this node has more neighbours." : "");
    note.className = "note" + (r.capped ? " warn" : "");
  }
}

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
  lastW = $("gv-stage").clientWidth;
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
if (matchMedia("(min-width: 1024px)").matches) $("graph-box").open = true;

showTab(location.hash.slice(1));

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
