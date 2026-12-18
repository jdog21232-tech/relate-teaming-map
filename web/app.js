// Teaming Map browser view: tabs, the question, the contract path (in the list and in the hero map), and the live graph.
import { openGraph, counts, departments, partners, path, graph, expand, network, firm, stats, PARTNERS, PATH, WARM_INTROS, RIVALS, FAMILY, UMBRELLA, DERIVE } from "./graph.js?v=20261203e";
import { createGraphView, caption, short, MAX_NODES } from "./graphview.js?v=20261203b";
import { openDetails } from "./details.js?v=20261203c";
import { openFirm } from "./firmpanel.js?v=20261203b";

const $ = (id) => document.getElementById(id);
const money = (n) => (n == null ? "" : "$" + Math.round(n).toLocaleString("en-US"));
const big$ = (n) => (!n ? "$0" : n >= 1e9 ? `$${(n / 1e9).toFixed(1)}B` : n >= 1e6 ? `$${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `$${Math.round(n / 1e3)}K` : money(n));
const num = (n) => Number(n || 0).toLocaleString("en-US");
const plural = (n, one, many = one + "s") => `${num(n)} ${n === 1 ? one : many}`;
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* private mode: fine */ } },
};
const KIND = { Agency: "Department", SubAgency: "Sub-agency", Office: "Contracting office", Award: "Prime award",
  Subaward: "Subaward", Recipient: "Firm", Place: "State" };
let db, currentKey = null, graphKey = null, lastGraph = null, started = false;

// ---------------- tabs (state in the URL hash: #research / #explore / #plan) ----------------
const TABS = ["research", "explore", "plan"];
function moveInk() {
  const sel = document.querySelector('.tab[aria-selected="true"]');
  const ink = document.querySelector(".tab-ink");
  if (!sel || !ink) return;
  ink.style.width = sel.offsetWidth + "px";
  ink.style.transform = `translateX(${sel.offsetLeft - 4}px)`;
}
function showTab(name, { focus = false, target = null } = {}) {
  if (!TABS.includes(name)) name = "research";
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
  if (name === "explore") startExplore();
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
if (window.ResizeObserver) new ResizeObserver(moveInk).observe(document.querySelector(".tabs"));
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

// ---------------- plan sections: start collapsed; chips open one, "back to top" closes it, one button opens all ----------------
const folds = [...document.querySelectorAll(".psec-fold")];
function syncAll() {
  const all = folds.every((d) => d.open);
  $("toc-all").textContent = all ? "Collapse all" : "Expand all";
  $("toc-all").setAttribute("aria-pressed", String(all));
}
$("toc-all").addEventListener("click", () => {
  const open = !folds.every((d) => d.open);
  for (const d of folds) d.open = open;
  syncAll();
  if (!open) window.scrollTo({ top: 0, behavior: reduced() ? "auto" : "smooth" });
});
for (const d of folds) d.addEventListener("toggle", syncAll);
document.addEventListener("click", (ev) => {
  const b = ev.target.closest("[data-top]");
  if (!b) return;
  const d = b.closest("details");
  if (d) d.open = false;
  window.scrollTo({ top: 0, behavior: reduced() ? "auto" : "smooth" });
});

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
  $("proof").innerHTML = `<span class="proof-btns"><a class="btn btn-gold btn-sm contract-link" href="${esc(p.url)}" target="_blank" rel="noopener">` +
    `Open contract ${esc(p.piid)} on USAspending.gov <span aria-hidden="true">&#8599;</span></a>` +
    detailsBtn(p.url, { piid: p.piid, prime: p.prime, obligated: p.obligated }) + "</span>" +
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
    const q = path(db, btn.dataset.key), n = network(db, q.sub_key, q.prime_key, q.award_key);
    if ((kind === "intros" ? n.intros : kind === "rivals" ? n.rivals : kind === "umbrella" ? n.umbrella : n.family).length)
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
// A firm card opens a window with what the graph holds on that firm and its link to the selected answer (web/firmpanel.js).
let netAnswer = null;
// The <li> stays a list item (click anywhere on it with a mouse); keyboard and screen readers use the real button inside.
const card = (kind, r) => ` class="net-card" data-firm="${esc(r.key)}" data-kind="${kind}"`;
const more = (r) => `<button type="button" class="net-more" aria-haspopup="dialog">Details<span class="vh"> for ${esc(r.name)}</span> <span aria-hidden="true">&#8250;</span></button>`;
function openCard(li) {
  if (!li || !netAnswer) return;
  const p = netAnswer, kind = li.dataset.kind;
  let f;
  try { f = firm(db, li.dataset.firm, { kind, me: p.sub_key, prime: p.prime_key }); }
  catch (e) { console.error(e); f = null; }
  const btn = li.querySelector(".net-more");
  if (!f) { if (btn) btn.textContent = "Details unavailable"; return; }
  openFirm(f, { kind, meName: p.sub }, btn || li);
}
$("net-box").addEventListener("click", (ev) => openCard(ev.target.closest("li[data-firm]")));
function showNetwork(p) {
  netAnswer = p;
  const t0 = performance.now();
  const n = network(db, p.sub_key, p.prime_key, p.award_key);
  const ms = performance.now() - t0;
  $("net-for").textContent = `for ${p.sub} · ${ms.toFixed(0)} ms`;
  const fam = n.family;
  $("nn-1").textContent = n.intros.length; $("nn-2").textContent = n.rivals.length; $("nn-3").textContent = fam.length;
  const plain = (s) => String(s).replace(/\.$/, "");
  $("nq-1").innerHTML = n.intros.length
    ? `<b>${esc(p.sub)}</b> has never subbed for these ${plural(n.intros.length, "prime")}. Each card names the partner to ask for an introduction.`
    : "";
  $("nl-1").innerHTML = n.intros.length ? n.intros.map((r) =>
    `<li${card("intros", r)}><div class="net-top"><b>${esc(r.name)}</b><span class="meta">${plural(r.introducers, "possible introducer")}</span></div>` +
    `<p class="net-ask"><span class="net-tag">Ask</span><span class="gold-t">${esc(plain(r.peer))}</span></p>` +
    `<p class="net-why">They sub for ${esc(plain(r.mine))} (your prime) and for ${esc(plain(r.name))}.</p>${more(r)}</li>`).join("")
    : `<li class="empty">No warm introductions: ${esc(p.sub)}'s primes share no other subcontractors.${suggest("intros")}</li>`;
  $("nq-2").innerHTML = n.rivals.length
    ? `${plural(n.rivals.length, "firm")} also sub to <b>${esc(p.sub)}</b>'s primes. Watch them on the next bid, or team up.` : "";
  $("nl-2").innerHTML = n.rivals.length ? n.rivals.map((r) =>
    `<li${card("rivals", r)}><div class="net-top"><b>${esc(r.name)}</b><span class="meta">${plural(r.shared, "shared prime")}</span></div>` +
    `<p class="net-why">Also subs for ${esc(r.primes.map(plain).join(" and "))}.</p>${more(r)}</li>`).join("")
    : `<li class="empty">No other firm subs to the same primes.${suggest("rivals")}</li>`;
  $("nq-3").innerHTML = fam.length
    ? `<b>${esc(p.prime)}</b> is one of ${fam[0].members} <b>${esc(fam[0].family)}</b> business units that file separately. The other ${fam.length}:`
    : "";
  $("nl-3").innerHTML = fam.length ? fam.map((r) =>
    `<li${card("family", r)}><div class="net-top"><b>${esc(r.name)}</b><span class="meta">${esc([r.city, r.state].filter(Boolean).join(", "))}</span></div>` +
    `<p class="net-why">${plural(r.awards, "prime award")} · subs work to ${plural(r.partners, "firm")}</p>${more(r)}</li>`).join("")
    : `<li class="empty">No corporate family on file for ${esc(p.prime)}.${suggest("family")}</li>`;
  const um = n.umbrella;
  $("nn-4").textContent = um.length;
  // one name per firm (some file under two registrations), and the selected sub shown as "you"
  const firmKey = (s) => String(s).toUpperCase().replace(/[.,]/g, "").replace(/\b(LLC|INC|CORP|CORPORATION|CO|LTD|THE)\b/g, "").replace(/\s+/g, " ").trim();
  const subsHtml = (names) => [...new Map(names.map((s) => [firmKey(s), s])).entries()].map(([k, s]) =>
    k === firmKey(p.sub) ? `<span class="gold-t">you</span>` : esc(plain(s))).join(", ");
  $("nq-4").innerHTML = um.length
    ? `${esc(p.prime)} placed order ${esc(p.piid)} under umbrella contract <a href="${esc(um[0].vehicle_url)}" target="_blank" rel="noopener">${esc(um[0].vehicle)} &#8599;</a>. ` +
      `${plural(um.length, "other order")} under it here; the subs on them already know this work.`
    : "";
  $("nl-4").innerHTML = um.length ? um.map((r) =>
    `<li><div class="net-top"><b>Order ${esc(r.piid)}</b><span class="meta">${esc(money(r.obligated))} · ${esc(r.prime)}</span></div>` +
    (r.work ? `<p class="net-why">${esc(r.work)}</p>` : "") +
    `<p class="net-ask">${r.subawards ? `<span class="net-tag">Subs</span>${subsHtml(r.subs)}${r.subs.length >= 3 ? " …" : ""}` : `<span class="net-tag">Subs</span>none reported`}</p>` +
    `<p class="net-why">${plural(r.subawards, "subaward")}${r.subbed ? " · " + esc(money(r.subbed)) : ""} · ` +
    `<button type="button" class="link-btn" data-details="${esc(r.url)}">Contract details</button></p></li>`).join("")
    : `<li class="empty">Order ${esc(p.piid)} is not under an umbrella contract shared with other orders here.${suggest("umbrella")}</li>`;
  for (const r of um) detailsInfo.set(r.url, { piid: r.piid, prime: r.prime, obligated: r.obligated, description: r.work });
  for (const i of [1, 2, 3, 4]) $("nq-" + i).hidden = !$("nq-" + i).innerHTML;
  $("net-cypher").textContent = "// built once, right after the slice loads:\n" + DERIVE.TEAMED_WITH.trim() + "\n\n" + DERIVE.Family.trim() +
    "\n\n" + DERIVE.Vehicle.trim() +
    "\n\n// warm intros (key = the subcontractor):" + WARM_INTROS + "\n\n// rivals:" + RIVALS + "\n\n// prime's family (key = the prime):" + FAMILY +
    "\n\n// same umbrella (key = the prime award):" + UMBRELLA;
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
    // open on the first of the top 5 answers (all visible on phones too) whose subcontractor also has a teaming network to show
    // (the one with the most non-empty network tabs; ties go to the higher-ranked answer)
    let first = 0, best = -1;
    rows.slice(0, 5).forEach((r, i) => {
      const q = path(db, r.example), n = network(db, q.sub_key, q.prime_key, q.award_key);
      const score = [n.intros, n.rivals, n.family, n.umbrella].filter((l) => l.length).length;
      if (score > best) { best = score; first = i; }
    });
    $("answers").innerHTML = rows.map((r, i) =>
      `<li><button type="button" data-key="${esc(r.example)}" aria-pressed="${i === first}">` +
      `<span class="pair">${esc(r.prime)} <span class="arrow">&rarr;</span> ${esc(r.sub)}</span>` +
      `<span class="meta">${r.subawards} subaward${r.subawards === 1 ? "" : "s"} · ${money(r.dollars)}</span></button></li>`).join("");
    showPath(rows[first].example);
  }
  const more = $("ans-more"), list = $("answers");
  list.classList.add("clip");
  more.hidden = rows.length <= 5;
  more.textContent = `Show all ${rows.length} answers`;
  more.setAttribute("aria-expanded", "false");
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
$("gv-organize").addEventListener("click", () => view.organize());
// Reset: back to the answer's own graph as first drawn (expanded nodes removed, layout, zoom and selection restored).
$("gv-reset").addEventListener("click", () => { if (graphKey) showGraph(graphKey); });
let lastW = 0;
addEventListener("resize", () => {
  const w = $("gv-stage").clientWidth;
  if (lastGraph && w && Math.abs(w - lastW) > 80) { lastW = w; view.relayout(); }
});

function summary(n) {
  const p = n.props;
  switch (n.label) {
    case "Award": return [p.obligated != null && `${money(p.obligated)} obligated`, p.description && short(p.description, 48)].filter(Boolean);
    case "Subaward": return [p.amount != null && money(p.amount), p.fy && `FY${p.fy}`].filter(Boolean);
    case "Recipient": return [[p.city, p.state].filter(Boolean).join(", "), p.small_business && "small business"].filter(Boolean);
    default: return [p.key && `code ${p.key}`].filter(Boolean);
  }
}

// The side panel: readable names for the stored properties, in a useful order, plus live counts per node type.
const PROP_ORDER = ["name", "piid", "description", "award_type", "parent_piid", "obligated", "potential_value", "start_date", "end_date",
  "naics", "psc", "set_aside", "number", "amount", "action_date", "fy", "city", "state", "uei", "parent_name", "parent_uei", "level", "key"];
const PROP_NAME = { name: "Name", piid: "Contract ID", description: "Work", award_type: "Type", parent_piid: "Parent contract",
  obligated: "Obligated", potential_value: "Potential value", start_date: "Starts", end_date: "Ends", naics: "Industry (NAICS)",
  psc: "Product / service", set_aside: "Set-aside", number: "Subaward no.", amount: "Amount", action_date: "Reported", fy: "Fiscal year",
  city: "City", state: "State", uei: "UEI", parent_name: "Parent company", parent_uei: "Parent UEI", level: "Level", key: "Code" };
const HIDE = { Award: ["key", "piid"], Subaward: ["key", "number"], Recipient: ["key", "name"], Place: ["level", "name"],
  Agency: ["name"], SubAgency: ["name"], Office: ["name"] };
const CERTS = { small_business: "small business", woman_owned: "woman-owned", veteran_owned: "veteran-owned", sdvosb: "service-disabled veteran-owned",
  hubzone: "HUBZone", sba_8a: "SBA 8(a)", minority_owned: "minority-owned" };
const contractBtn = (url, piid, verb) => `<a class="btn btn-gold btn-sm contract-link side-link" href="${esc(url)}" target="_blank" rel="noopener">` +
  `${verb}${piid ? " " + esc(piid) : ""} on USAspending.gov <span aria-hidden="true">&#8599;</span></a>`;
// "Contract details": a window that reads the contract live from USAspending's public API (web/details.js).
const detailsInfo = new Map();
function detailsBtn(url, info, extra = "") {
  detailsInfo.set(url, info);
  return `<button type="button" class="btn btn-ghost btn-sm details-btn${extra}" data-details="${esc(url)}" aria-haspopup="dialog">` +
    `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="3"/><path d="M7 9h10M7 13h10M7 17h6"/></svg>` +
    `Contract details</button>`;
}
document.addEventListener("click", (ev) => {
  const b = ev.target.closest("[data-details]");
  if (b) openDetails(b.dataset.details, detailsInfo.get(b.dataset.details));
});
function statLines(label, r) {
  const li = (big, text) => `<li><b>${esc(big)}</b>${esc(text)}</li>`;
  if (r.awards != null && "obligated" in r) return [li(num(r.awards), r.awards === 1 ? " prime award" : " prime awards"),
    li(big$(r.obligated), " obligated"), li(num(r.primes), r.primes === 1 ? " prime" : " primes"),
    li(num(r.subawards), r.subawards === 1 ? " subaward" : " subawards"), li(big$(r.subbed), " subcontracted"),
    li(num(r.subs), r.subs === 1 ? " subcontractor" : " subcontractors")].join("");
  if (label === "Award") return [li(r.prime || "", " holds it"), li(num(r.subawards), r.subawards === 1 ? " subaward" : " subawards"),
    li(big$(r.subbed), " subcontracted"), li(num(r.subs), r.subs === 1 ? " subcontractor" : " subcontractors")].join("");
  if (label === "Subaward") return [li(r.prime, " (prime)"), li(r.sub, " (subcontractor)")].join("");
  if (label === "Recipient") return [
    li("As a prime: ", r.awards ? `${plural(r.awards, "award")}, subs work to ${plural(r.subs, "firm")}` : "no prime awards here"),
    li("As a sub: ", r.subawards ? `${plural(r.subawards, "subaward")} from ${plural(r.primes, "prime")}` : "no subawards here"),
    r.family ? li("Family: ", `${r.family} (${r.members} business units)`) : ""].join("");
  if (label === "Place") return li(num(r.firms), r.firms === 1 ? " firm based here" : " firms based here");
  return "";
}

const expanded = new Set();
function showSide(n) {
  if (!n) {
    $("side").innerHTML = '<p class="note">Click any node to see its properties here, then expand its neighbours with a live Cypher query.</p>';
    return;
  }
  const p = n.props;
  const certs = Object.entries(CERTS).filter(([k]) => p[k] === true).map(([, v]) => v);
  const rows = PROP_ORDER.filter((k) => p[k] != null && p[k] !== "" && !(HIDE[n.label] || []).includes(k)).map((k) => {
    const v = p[k];
    const val = k === "obligated" || k === "amount" || k === "potential_value" ? money(v) : k === "fy" ? `FY${v}` : String(v);
    return `<dt>${esc(PROP_NAME[k] || k)}</dt><dd>${esc(val)}</dd>`;
  }).join("") + (certs.length ? `<dt>Certifications</dt><dd>${esc(certs.join(" · "))}</dd>` : "");
  const st = stats(db, n.label, p.key);
  const done = expanded.has(n.id), deg = view.degreeShown(n.id);
  const link = n.label === "Award" && p.url ? contractBtn(p.url, "", "Open this contract") +
      detailsBtn(p.url, { piid: p.piid, prime: st?.row.prime, obligated: p.obligated, description: p.description }, " side-link")
    : n.label === "Subaward" && st?.row.url ? contractBtn(st.row.url, st.row.piid, "Open prime contract") +
      detailsBtn(st.row.url, { piid: st.row.piid, prime: st.row.prime }, " side-link") : "";
  $("side").innerHTML = `<span class="kind"><i class="k-${n.label}"></i>${KIND[n.label]} &middot; :${n.label}</span>` +
    `<h4>${esc(caption(n))}</h4>` + link +
    (st ? `<div class="side-stats"><p class="side-h">In this graph <span>live query, ${st.ms.toFixed(1)} ms</span></p><ul>${statLines(n.label, st.row)}</ul></div>` : "") +
    `<p class="side-h">On the record</p><dl class="props">${rows}</dl>` +
    `<p class="note">${deg} relationship${deg === 1 ? "" : "s"} drawn for this node.</p>` +
    `<button type="button" class="btn ${link ? "btn-ghost" : "btn-gold"}" id="gv-expand-btn"${done ? " disabled" : ""}>${done ? "Neighbours expanded" : "Expand neighbours"}</button>` +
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
// The Research tab loads the larger market graph first; this tab's slice loads once that is ready, or at once if Explore is opened first.
async function startExplore() {
  if (started) return;
  started = true;
  try {
  const t0 = performance.now();
  const slice = await (await fetch("./data/slice.json")).json();
  db = await openGraph(slice);
  const c = counts(db);
  const ms = performance.now() - t0;
  $("status").hidden = true;  // the hero stats already show the counts and the load time
  $("hs-nodes").textContent = c.nodes.toLocaleString("en-US");
  $("hs-rels").textContent = c.rels.toLocaleString("en-US");
  $("hs-ms").textContent = `(${(ms / 1000).toFixed(1)} s)`;
  for (const d of departments(db)) $("agency").insertAdjacentHTML("beforeend", `<option value="${esc(d.code)}">${esc(d.name)}</option>`);
  $("state").disabled = $("agency").disabled = false;
  ask();
} catch (err) {
  $("status").className = "status err";
  $("status").textContent = "Could not start: " + err.message +
    (location.protocol === "file:" ? " Open this page through a local web server: python3 -m http.server 8000 -d web" : "");
}
}
addEventListener("tm:market-ready", () => setTimeout(startExplore, 300), { once: true });
setTimeout(startExplore, 8000);
