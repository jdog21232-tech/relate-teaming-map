// A small interactive node-link view in plain SVG (no library). Used by index.html for the graph behind one answer.
// Layout is deterministic and layered: Department -> Sub-agency -> Office -> Prime award -> Subawards (a tidy grid)
// -> Firm -> State, top to bottom (left to right only on very wide stages). Label boxes are checked for
// collisions. Expanded neighbours are placed on an arc around the node they came from. Drag, zoom, pan, hover, select.

export const MAX_NODES = 150;
const NS = "http://www.w3.org/2000/svg";
const RADIUS = { Agency: 15, SubAgency: 13, Office: 12, Award: 11, Subaward: 6, Recipient: 14, Place: 10 };
const LAYER = { Agency: 0, SubAgency: 1, Office: 2, Award: 3, Subaward: 4, Recipient: 5, Place: 6 };
const FONT = 13, CHAR = FONT * 0.6, LABEL_MAX = 22, CELL = 26;
const reduce = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export function caption(n) {
  const p = n.props;
  switch (n.label) {
    case "Award": return p.piid || p.key;
    case "Subaward": return p.number ? `#${p.number}` : "subaward";
    case "Place": return p.name ? titleCase(p.name) : p.key;
    default: return p.name || p.key;
  }
}
const titleCase = (s) => String(s).toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
export const short = (s, n = LABEL_MAX) => (s.length > n ? s.slice(0, n - 1).trimEnd() + "…" : s);
const el = (tag, attrs = {}) => {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  return e;
};
const ease = (t) => 1 - Math.pow(1 - t, 3);

export function createGraphView(host, { onSelect, onExpand, onHover } = {}) {
  const svg = el("svg", { class: "gv-svg", role: "group", "aria-label": "Interactive graph. Drag nodes, scroll or use the buttons to zoom, Enter on a node to select it, E to expand it." });
  const defs = el("defs");
  defs.innerHTML = `<marker id="gv-arrow" viewBox="0 0 10 10" refX="10" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
    <path d="M0,1 L10,5 L0,9z" fill="currentColor"/></marker>`;
  const view = el("g", { class: "gv-view" });
  const gLinks = el("g", { class: "gv-links" });
  const gNodes = el("g", { class: "gv-nodes" });
  view.append(gLinks, gNodes);
  svg.append(defs, view);
  host.append(svg);

  const nodes = new Map();  // id -> {id, label, props, x, y, g, text, lab}
  const links = new Map();  // id -> {id, s, t, type, line, text}
  let tf = { x: 0, y: 0, k: 1 }, selected = null, path = [], vertical = false, anim = 0;

  const size = () => ({ w: svg.clientWidth || 800, h: svg.clientHeight || 500 });
  const applyTf = () => view.setAttribute("transform", `translate(${tf.x.toFixed(1)},${tf.y.toFixed(1)}) scale(${tf.k.toFixed(4)})`);

  // ---------------- nodes and links ----------------
  function makeNode(raw) {
    const label = raw.labels[0];
    const n = { id: raw.id, label, props: raw.properties, x: 0, y: 0 };
    const g = el("g", { class: `gv-node gv-${label}`, tabindex: "0", role: "button", "aria-label": `${label}: ${caption(n)}` });
    const r = RADIUS[label] || 9;
    g.append(el("circle", { class: "gv-halo", r: r + 6 }), el("circle", { class: "gv-dot", r }));
    if (label !== "Subaward") {
      n.text = el("text", { class: "gv-label" });
      n.text.textContent = short(caption(n));
      g.append(n.text);
    }
    n.g = g;
    gNodes.append(g);
    nodes.set(n.id, n);
    wireNode(n);
    return n;
  }
  function addLink(raw) {
    if (links.has(raw.id) || !nodes.has(raw.start_node) || !nodes.has(raw.end_node)) return;
    const l = { id: raw.id, s: nodes.get(raw.start_node), t: nodes.get(raw.end_node), type: raw.type };
    l.line = el("line", { class: `gv-link gv-l-${raw.type}`, "marker-end": "url(#gv-arrow)" });
    gLinks.prepend(l.line);
    l.text = el("text", { class: "gv-ltext" });
    l.text.textContent = raw.type;
    gLinks.append(l.text);
    links.set(l.id, l);
  }
  const labelled = (n) => !!n.text;
  // Label placement: below (or above) the node on wide stages, to the right on narrow ones.
  function placeLabel(n, side) {
    if (!n.text) return;
    const r = RADIUS[n.label] || 9;
    if (vertical) n.lab = { dx: r + 8, dy: 4.5, anchor: "start" };
    else n.lab = side === "above" ? { dx: 0, dy: -r - 8, anchor: "middle" } : { dx: 0, dy: r + FONT + 4, anchor: "middle" };
    n.text.setAttribute("x", n.lab.dx); n.text.setAttribute("y", n.lab.dy); n.text.setAttribute("text-anchor", n.lab.anchor);
  }
  function labelBox(n) {
    const w = n.text.textContent.length * CHAR, h = FONT + 2;
    const x0 = n.lab.anchor === "middle" ? n.x - w / 2 : n.x + n.lab.dx;
    return { x0: x0 - 3, x1: x0 + w + 3, y0: n.y + n.lab.dy - FONT, y1: n.y + n.lab.dy - FONT + h };
  }
  const overlap = (a, b) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;

  // ---------------- deterministic layered layout ----------------
  function layout() {
    const { w, h } = size();
    vertical = w < h * 2.2;  // top-down unless the stage is very wide: the path reads best as a column
    const gap = vertical ? 92 : 176, step = vertical ? 220 : 64;
    const by = (fn) => [...nodes.values()].filter(fn);
    const onPath = new Set(path.map((n) => n.id));
    const pSub = path[4], firm = path[5];
    const subs = by((n) => n.label === "Subaward");
    const primes = by((n) => n.label === "Recipient" && !onPath.has(n.id));
    // Subaward grid, centred on the path subaward.
    const main = Math.max(1, Math.ceil(Math.sqrt(subs.length / (vertical ? 3 : 2))));
    const lat = Math.max(1, Math.ceil(subs.length / main));
    // Busy layers wrap into extra rows (at most 2 * KMAX nodes per row) instead of one very long line.
    const KMAX = vertical ? (w < 600 ? 1 : 2) : 5, ROWGAP = vertical ? 46 : 150;
    const extra = [0, 1, 2, 3].map((layer) => Math.max(0, Math.ceil(by((n) => LAYER[n.label] === layer && !onPath.has(n.id)).length / (2 * KMAX)) - 1));
    const L = { 0: 0 };
    for (let i = 1; i <= 3; i++) L[i] = L[i - 1] + gap + extra[i - 1] * ROWGAP;
    const gridStart = L[3] + extra[3] * ROWGAP + gap * 0.7;
    L[5] = gridStart + (main - 1) * CELL + gap * 0.8;
    L[6] = L[5] + gap * (vertical ? 0.9 : 0.85);
    L[4] = gridStart;
    const pos = new Map();  // id -> [mainAxis, lateral]
    const cells = [];
    for (let i = 0; i < main; i++) for (let j = 0; j < lat; j++) cells.push([gridStart + i * CELL, (j - (lat - 1) / 2) * CELL]);
    const mid = gridStart + ((main - 1) / 2) * CELL;
    cells.sort((a, b) => Math.hypot(a[0] - mid, a[1]) - Math.hypot(b[0] - mid, b[1]) || a[1] - b[1] || a[0] - b[0]);
    const ordered = [pSub, ...subs.filter((n) => n !== pSub).sort((a, b) => (b.props.amount || 0) - (a.props.amount || 0))].filter(Boolean);
    ordered.forEach((n, i) => pos.set(n.id, cells[i] || [gridStart, i * CELL]));
    if (pSub) pos.set(pSub.id, [mid, 0]);
    const gridHalf = ((lat - 1) / 2) * CELL;
    // Path spine at lateral 0.
    path.forEach((n, i) => { if (n.label !== "Subaward") pos.set(n.id, [L[i], 0]); });
    // Other members of a layer fan out alternately on both sides of the spine.
    const fan = (list, layer, start = 1) => list.forEach((n, i) => {
      const row = layer <= 3 ? Math.floor(i / (2 * KMAX)) : 0, j = layer <= 3 ? i % (2 * KMAX) : i;
      const k = Math.floor(j / 2) + start, sgn = j % 2 ? -1 : 1;
      pos.set(n.id, [L[layer] + row * ROWGAP, sgn * k * step]);
    });
    for (const layer of [0, 1, 2, 3]) fan(by((n) => LAYER[n.label] === layer && !onPath.has(n.id) && !pos.has(n.id)), layer);
    // Prime firm(s): beside the subaward grid, on the side away from the spine.
    primes.forEach((n, i) => pos.set(n.id, [mid, -(gridHalf + step * (vertical ? 1 : 1.1) + i * step)]));
    // States sit next to the firm they belong to.
    const placeOf = new Map();
    for (const l of links.values()) if (l.type === "LOCATED_IN") { if (!placeOf.has(l.s.id)) placeOf.set(l.s.id, []); placeOf.get(l.s.id).push(l.t); }
    for (const [fid, places] of placeOf) {
      const f = pos.get(fid);
      if (!f) continue;
      const isFirm = firm && fid === firm.id;
      places.forEach((p, i) => {
        if (pos.has(p.id)) return;
        const off = (i - (places.length - 1) / 2) * (vertical ? step * 0.55 : 56);
        pos.set(p.id, isFirm ? [L[6], f[1] + off] : [f[0] + gap * (vertical ? 0.9 : 0.75), f[1] + off]);
      });
    }
    // Anything left (rare): its layer, fanned out.
    for (let layer = 0; layer <= 6; layer++) fan(by((n) => (LAYER[n.label] ?? 6) === layer && !pos.has(n.id)), layer, 2);
    for (const n of nodes.values()) {
      const [a, b] = pos.get(n.id) || [0, 0];
      if (vertical) { n.x = b; n.y = a; } else { n.x = a; n.y = b; }
    }
    // Labels alternate above/below along the spine on wide stages so neighbours never share a line.
    path.forEach((n, i) => placeLabel(n, i % 2 ? "above" : "below"));
    for (const n of nodes.values()) if (!onPath.has(n.id)) placeLabel(n, n.y < 0 ? "above" : "below");
    resolveCollisions(onPath);
  }

  // Push non-path nodes along the lateral axis until no two label boxes overlap.
  function resolveCollisions(fixed) {
    const ls = [...nodes.values()].filter(labelled);
    for (let pass = 0; pass < 40; pass++) {
      let moved = false;
      for (let i = 0; i < ls.length; i++) for (let j = i + 1; j < ls.length; j++) {
        const a = ls[i], b = ls[j];
        if (!overlap(labelBox(a), labelBox(b))) continue;
        const m = fixed.has(b.id) ? a : b, other = m === a ? b : a;
        if (fixed.has(m.id)) continue;
        const dir = (vertical ? m.x - other.x : m.y - other.y) >= 0 ? 1 : -1;
        if (vertical) m.x += dir * 24; else m.y += dir * 24;
        moved = true;
      }
      if (!moved) break;
    }
  }

  // ---------------- expand: arc around the origin ----------------
  function placeAround(o, fresh) {
    const all = [...nodes.values()].filter((n) => !fresh.includes(n));
    let cx = 0, cy = 0;
    for (const n of all) { cx += n.x; cy += n.y; }
    cx /= all.length || 1; cy /= all.length || 1;
    let ang = Math.atan2(o.y - cy, o.x - cx);
    if (Math.abs(o.x - cx) < 1 && Math.abs(o.y - cy) < 1) ang = Math.PI / 2;
    let i = 0, ring = 0;
    while (i < fresh.length) {
      const r = 120 + ring * 64, span = Math.PI * 0.9, cap = Math.max(3, Math.floor((r * span) / 40));
      const take = Math.min(cap, fresh.length - i);
      for (let k = 0; k < take; k++, i++) {
        const n = fresh[i];
        const a = ang + (take === 1 ? 0 : (k / (take - 1) - 0.5) * span);
        let rr = r, x = 0, y = 0;
        for (let tries = 0; tries < 12; tries++) {  // step outward until clear of existing nodes
          x = o.x + Math.cos(a) * rr; y = o.y + Math.sin(a) * rr;
          if (all.every((m) => Math.hypot(m.x - x, m.y - y) > 30)) break;
          rr += 22;
        }
        n.tx = x; n.ty = y; n.x = o.x; n.y = o.y;
      }
      ring++;
    }
    for (const n of fresh) placeLabel(n, n.ty < o.y ? "above" : "below");
  }

  // ---------------- drawing ----------------
  function draw() {
    for (const n of nodes.values()) n.g.setAttribute("transform", `translate(${n.x.toFixed(1)},${n.y.toFixed(1)})`);
    for (const l of links.values()) {
      const dx = l.t.x - l.s.x, dy = l.t.y - l.s.y, d = Math.hypot(dx, dy) || 1;
      const rs = (RADIUS[l.s.label] || 9) + 1, rt = (RADIUS[l.t.label] || 9) + 3;
      l.line.setAttribute("x1", (l.s.x + dx / d * rs).toFixed(1)); l.line.setAttribute("y1", (l.s.y + dy / d * rs).toFixed(1));
      l.line.setAttribute("x2", (l.t.x - dx / d * rt).toFixed(1)); l.line.setAttribute("y2", (l.t.y - dy / d * rt).toFixed(1));
      const mx = (l.s.x + l.t.x) / 2, my = (l.s.y + l.t.y) / 2;
      l.text.setAttribute("x", (vertical ? mx + 8 : mx).toFixed(1)); l.text.setAttribute("y", (vertical ? my + 4 : my - 6).toFixed(1));
      l.text.setAttribute("text-anchor", vertical ? "start" : "middle");
    }
  }
  // Organize: re-run the layered layout over every node now on screen (expanded ones included) and glide them there.
  function organize() {
    if (!nodes.size) return;
    cancelAnimationFrame(anim);
    const all = [...nodes.values()], from = all.map((n) => [n.x, n.y]);
    layout();
    all.forEach((n, i) => { n.tx = n.x; n.ty = n.y; [n.x, n.y] = from[i]; });
    tweenNodes(all, () => camTo(all, 1.25));
  }
  function tweenNodes(fresh, done) {
    if (reduce() || !fresh.length) { for (const n of fresh) { n.x = n.tx; n.y = n.ty; } draw(); done?.(); return; }
    const from = fresh.map((n) => [n.x, n.y]), t0 = performance.now();
    cancelAnimationFrame(anim);
    const stepFn = (now) => {
      const t = Math.min(1, (now - t0) / 450), e = ease(t);
      fresh.forEach((n, i) => { n.x = from[i][0] + (n.tx - from[i][0]) * e; n.y = from[i][1] + (n.ty - from[i][1]) * e; });
      draw();
      if (t < 1) anim = requestAnimationFrame(stepFn); else done?.();
    };
    anim = requestAnimationFrame(stepFn);
  }

  // ---------------- camera ----------------
  function bounds(list) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const n of list) {
      const r = (RADIUS[n.label] || 9) + 6;
      x0 = Math.min(x0, n.x - r); x1 = Math.max(x1, n.x + r); y0 = Math.min(y0, n.y - r); y1 = Math.max(y1, n.y + r);
      if (n.text && n.lab) { const b = labelBox(n); x0 = Math.min(x0, b.x0); x1 = Math.max(x1, b.x1); y0 = Math.min(y0, b.y0); y1 = Math.max(y1, b.y1); }
    }
    return { x0, y0, x1, y1 };
  }
  function target(list, maxK) {
    const { w, h } = size(), b = bounds(list), pad = 24, right = 64, top = 64;  // keep clear of the zoom and Organize/Reset buttons
    const k = Math.min(maxK, Math.max(0.12, Math.min((w - pad - right) / (b.x1 - b.x0 || 1), (h - pad - top) / (b.y1 - b.y0 || 1))));
    return { k, x: (w - right + pad) / 2 - ((b.x0 + b.x1) / 2) * k, y: (h + top - pad) / 2 - ((b.y0 + b.y1) / 2) * k };
  }
  function camTo(list, maxK = 1.25, instant = false) {
    if (!list.length) return;
    const to = target(list, maxK);
    if (instant || reduce()) { tf = to; applyTf(); return; }
    const from = { ...tf }, t0 = performance.now();
    const stepFn = (now) => {
      const t = Math.min(1, (now - t0) / 420), e = ease(t);
      tf = { k: from.k + (to.k - from.k) * e, x: from.x + (to.x - from.x) * e, y: from.y + (to.y - from.y) * e };
      applyTf();
      if (t < 1) requestAnimationFrame(stepFn);
    };
    requestAnimationFrame(stepFn);
  }
  function zoomAt(px, py, factor) {
    const k = Math.max(0.12, Math.min(4, tf.k * factor));
    tf.x = px - (px - tf.x) * (k / tf.k); tf.y = py - (py - tf.y) * (k / tf.k); tf.k = k;
    applyTf();
  }

  // ---------------- selection ----------------
  function select(id) {
    selected = id;
    const nb = new Set(id == null ? [] : [id]);
    for (const l of links.values()) {
      const on = id != null && (l.s.id === id || l.t.id === id);
      l.line.classList.toggle("on", on);
      if (on) { nb.add(l.s.id); nb.add(l.t.id); }
    }
    for (const n of nodes.values()) {
      n.g.classList.toggle("sel", n.id === id);
      n.g.classList.toggle("dim", id != null && !nb.has(n.id));
      n.g.setAttribute("aria-pressed", String(n.id === id));
    }
    for (const l of links.values()) l.line.classList.toggle("dim", id != null && !l.line.classList.contains("on"));
    onSelect?.(id == null ? null : nodes.get(id));
  }
  function markPath() {
    const ids = new Set(path.map((n) => n.id));
    for (const n of nodes.values()) n.g.classList.toggle("focal", ids.has(n.id));
    for (const l of links.values()) {
      const on = ids.has(l.s.id) && ids.has(l.t.id);
      l.line.classList.toggle("path", on);
      l.text.classList.toggle("show", on);
    }
  }

  // ---------------- pointer: drag nodes, pan background, wheel and pinch zoom ----------------
  const pt = (ev) => { const r = svg.getBoundingClientRect(); return { x: ev.clientX - r.left, y: ev.clientY - r.top }; };
  let drag = null, pinch = null;
  const pointers = new Map();
  function wireNode(n) {
    n.g.addEventListener("pointerdown", (ev) => {
      ev.stopPropagation();
      n.g.setPointerCapture?.(ev.pointerId);
      const p = pt(ev);
      drag = { n, sx: p.x, sy: p.y, moved: false };
    });
    n.g.addEventListener("pointermove", (ev) => {
      if (!drag || drag.n !== n) return;
      const p = pt(ev);
      if (Math.abs(p.x - drag.sx) + Math.abs(p.y - drag.sy) > 4) drag.moved = true;
      if (!drag.moved) return;
      n.x = (p.x - tf.x) / tf.k; n.y = (p.y - tf.y) / tf.k;
      draw();
    });
    n.g.addEventListener("pointerup", () => {
      if (!drag || drag.n !== n) return;
      if (!drag.moved) select(n.id);
      drag = null;
    });
    n.g.addEventListener("dblclick", (ev) => { ev.preventDefault(); onExpand?.(n); });
    n.g.addEventListener("keydown", (ev) => {
      if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); select(n.id); }
      if (ev.key === "e" || ev.key === "E") onExpand?.(n);
    });
    n.g.addEventListener("pointerenter", (ev) => onHover?.(n, ev));
    n.g.addEventListener("pointerleave", () => onHover?.(null));
    n.g.addEventListener("focus", () => onHover?.(n, null));
    n.g.addEventListener("blur", () => onHover?.(null));
  }
  svg.addEventListener("pointerdown", (ev) => {
    pointers.set(ev.pointerId, pt(ev));
    svg.setPointerCapture?.(ev.pointerId);
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), k: tf.k };
      drag = null;
    } else drag = { pan: true, sx: ev.clientX, sy: ev.clientY, tx: tf.x, ty: tf.y, moved: false };
  });
  svg.addEventListener("pointermove", (ev) => {
    if (!pointers.has(ev.pointerId)) return;
    pointers.set(ev.pointerId, pt(ev));
    if (pinch && pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      zoomAt((a.x + b.x) / 2, (a.y + b.y) / 2, (pinch.k * Math.hypot(a.x - b.x, a.y - b.y) / pinch.d) / tf.k);
      return;
    }
    if (drag?.pan) {
      const dx = ev.clientX - drag.sx, dy = ev.clientY - drag.sy;
      if (Math.abs(dx) + Math.abs(dy) > 3) drag.moved = true;
      tf.x = drag.tx + dx; tf.y = drag.ty + dy; applyTf();
    }
  });
  const up = (ev) => {
    pointers.delete(ev.pointerId);
    if (pointers.size < 2) pinch = null;
    if (drag?.pan) { if (!drag.moved) select(null); drag = null; }
  };
  svg.addEventListener("pointerup", up);
  svg.addEventListener("pointercancel", up);
  svg.addEventListener("wheel", (ev) => { ev.preventDefault(); const p = pt(ev); zoomAt(p.x, p.y, Math.exp(-ev.deltaY * 0.0015)); }, { passive: false });

  // ---------------- public API ----------------
  return {
    // Replace the graph, lay it out, and point the camera at the answer's path.
    reset(rawNodes, rawRels, pathIds) {
      cancelAnimationFrame(anim);
      nodes.clear(); links.clear(); gNodes.replaceChildren(); gLinks.replaceChildren(); selected = null;
      let skipped = 0;
      const keep = new Set(pathIds);
      const sorted = [...rawNodes].sort((a, b) => (keep.has(b.id) ? 1 : 0) - (keep.has(a.id) ? 1 : 0));
      for (const raw of sorted) { if (nodes.size >= MAX_NODES) { skipped++; continue; } makeNode(raw); }
      for (const raw of rawRels) addLink(raw);
      path = pathIds.map((id) => nodes.get(id)).filter(Boolean);
      layout(); markPath(); draw();
      camTo(path.length ? path : [...nodes.values()], 1.25, true);
      return { added: nodes.size, skipped };
    },
    // Add an expand result around its origin node; returns how many were added and how many the cap left out.
    add(rawNodes, rawRels, originId) {
      const o = nodes.get(originId);
      const fresh = [];
      let skipped = 0;
      for (const raw of rawNodes) {
        if (nodes.has(raw.id)) continue;
        if (nodes.size >= MAX_NODES) { skipped++; continue; }
        fresh.push(makeNode(raw));
      }
      for (const raw of rawRels) addLink(raw);
      if (o) placeAround(o, fresh);
      markPath();
      if (selected != null) select(selected);
      tweenNodes(fresh, () => o && camTo([o, ...fresh], 1.1));
      return { added: fresh.length, skipped };
    },
    select,
    focusPath: () => camTo(path.length ? path : [...nodes.values()]),
    fitAll: () => camTo([...nodes.values()]),
    organize,
    relayout: () => { if (nodes.size) { layout(); draw(); camTo(path, 1.25, true); } },
    zoom(f) { const { w, h } = size(); zoomAt(w / 2, h / 2, f); },
    get size() { return nodes.size; },
    get relCount() { return links.size; },
    node: (id) => nodes.get(id),
    degreeShown: (id) => [...links.values()].filter((l) => l.s.id === id || l.t.id === id).length,
  };
}
