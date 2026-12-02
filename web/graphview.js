// A small interactive node-link view in plain SVG (no library): force layout, drag, zoom/pan, hover, select.
// Used by index.html for the graph behind one answer. Nodes and relationships come straight from Relate rows.

export const MAX_NODES = 150;
const NS = "http://www.w3.org/2000/svg";
const RADIUS = { Agency: 15, SubAgency: 13, Office: 12, Award: 10, Subaward: 6, Recipient: 14, Place: 10 };
const RANK = { Agency: 0, SubAgency: 1, Office: 2, Award: 3, Subaward: 4, Recipient: 5, Place: 6 };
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
const short = (s, n = 24) => (s.length > n ? s.slice(0, n - 1) + "…" : s);
const el = (tag, attrs = {}) => {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  return e;
};

export function createGraphView(host, { onSelect, onExpand, onHover } = {}) {
  const svg = el("svg", { class: "gv-svg", role: "group", "aria-label": "Interactive graph. Drag nodes, scroll or use the buttons to zoom, Enter on a node to select it." });
  const defs = el("defs");
  defs.innerHTML = `<marker id="gv-arrow" viewBox="0 0 10 10" refX="10" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
    <path d="M0,1 L10,5 L0,9z" fill="currentColor"/></marker>`;
  const view = el("g", { class: "gv-view" });
  const gLinks = el("g", { class: "gv-links" });
  const gNodes = el("g", { class: "gv-nodes" });
  view.append(gLinks, gNodes);
  svg.append(defs, view);
  host.append(svg);

  const nodes = new Map();  // id -> {id, label, props, x, y, vx, vy, fixed, g}
  const links = new Map();  // id -> {id, s, t, type, line, text}
  let tf = { x: 0, y: 0, k: 1 };
  let alpha = 0, raf = 0, selected = null, focal = new Set();

  const size = () => ({ w: svg.clientWidth || 800, h: svg.clientHeight || 500 });
  const applyTf = () => view.setAttribute("transform", `translate(${tf.x},${tf.y}) scale(${tf.k})`);

  function addNode(raw, seed) {
    if (nodes.has(raw.id)) return false;
    const label = raw.labels[0];
    const n = { id: raw.id, label, props: raw.properties, vx: 0, vy: 0, fixed: false };
    n.x = seed.x + (Math.random() - 0.5) * 60;
    n.y = seed.y + (Math.random() - 0.5) * 60;
    const g = el("g", { class: `gv-node gv-${label}`, tabindex: "0", role: "button",
      "aria-label": `${label}: ${caption(n)}` });
    const r = RADIUS[label] || 9;
    g.append(el("circle", { class: "gv-halo", r: r + 6 }), el("circle", { class: "gv-dot", r }));
    if (label !== "Subaward") {
      const t = el("text", { class: "gv-label", y: r + 14, "text-anchor": "middle" });
      t.textContent = short(caption(n));
      g.append(t);
    }
    n.g = g;
    gNodes.append(g);
    nodes.set(n.id, n);
    wireNode(n);
    return true;
  }

  function addLink(raw) {
    if (links.has(raw.id) || !nodes.has(raw.start_node) || !nodes.has(raw.end_node)) return;
    const l = { id: raw.id, s: nodes.get(raw.start_node), t: nodes.get(raw.end_node), type: raw.type };
    l.line = el("line", { class: `gv-link gv-l-${raw.type}`, "marker-end": "url(#gv-arrow)" });
    gLinks.append(l.line);
    if (l.s.label !== "Subaward" && l.t.label !== "Subaward") {
      l.text = el("text", { class: "gv-ltext", "text-anchor": "middle" });
      l.text.textContent = raw.type;
      gLinks.append(l.text);
    }
    links.set(l.id, l);
  }

  // Add nodes and relationships; returns how many nodes were added and how many were left out by the cap.
  function add(rawNodes, rawRels, origin) {
    let added = 0, skipped = 0;
    const o = origin && nodes.get(origin);
    for (const raw of rawNodes) {
      if (nodes.has(raw.id)) continue;
      if (nodes.size >= MAX_NODES) { skipped++; continue; }
      const label = raw.labels[0];
      // Seed new nodes near the node they were expanded from, or by their place in the contract chain.
      const seed = o ? { x: o.x, y: o.y } : { x: ((RANK[label] ?? 3) - 3) * 110 * Math.min(1, size().w / size().h), y: label === "Place" ? 80 : ((RANK[label] ?? 3) - 3) * 30 };
      if (addNode(raw, seed)) added++;
    }
    for (const raw of rawRels) addLink(raw);
    raise();
    if (o) fitted = false;
    kick(o ? 0.6 : 1);
    return { added, skipped };
  }

  function clear() {
    nodes.clear(); links.clear(); gNodes.replaceChildren(); gLinks.replaceChildren();
    selected = null; focal = new Set();
  }

  function raise() { for (const l of links.values()) if (l.text) gLinks.append(l.text); }

  // --- force layout -------------------------------------------------------------------------------
  function tick() {
    const arr = [...nodes.values()];
    const { w, h } = size(), asp = Math.max(0.4, Math.min(1, w / h)), gx = Math.min(0.03, 0.008 / (asp * asp));
    for (let i = 0; i < arr.length; i++) {
      const a = arr[i];
      for (let j = i + 1; j < arr.length; j++) {
        const b = arr[j];
        let dx = b.x - a.x, dy = b.y - a.y, d2 = dx * dx + dy * dy;
        if (d2 < 1) { dx = Math.random() - 0.5; dy = Math.random() - 0.5; d2 = 1; }
        if (d2 > 250000) continue;
        const f = (a.label === "Subaward" && b.label === "Subaward" ? 1100 : 2800) / d2 * alpha;
        const d = Math.sqrt(d2), fx = dx / d * f, fy = dy / d * f;
        a.vx -= fx; a.vy -= fy; b.vx += fx; b.vy += fy;
      }
    }
    for (const l of links.values()) {
      const dx = l.t.x - l.s.x, dy = l.t.y - l.s.y, d = Math.sqrt(dx * dx + dy * dy) || 1;
      const len = l.s.label === "Subaward" || l.t.label === "Subaward" ? 62 : 120;
      const f = (d - len) / d * 0.08 * alpha, fx = dx * f, fy = dy * f;
      l.s.vx += fx; l.s.vy += fy; l.t.vx -= fx; l.t.vy -= fy;
    }
    for (const n of arr) {
      n.vx -= n.x * gx * alpha; n.vy -= n.y * 0.008 * alpha;
      if (n.fixed) { n.vx = n.vy = 0; continue; }
      n.vx *= 0.6; n.vy *= 0.6;
      n.x += Math.max(-30, Math.min(30, n.vx)); n.y += Math.max(-30, Math.min(30, n.vy));
    }
    alpha *= 0.985;
  }

  function draw() {
    for (const n of nodes.values()) n.g.setAttribute("transform", `translate(${n.x.toFixed(1)},${n.y.toFixed(1)})`);
    for (const l of links.values()) {
      const dx = l.t.x - l.s.x, dy = l.t.y - l.s.y, d = Math.sqrt(dx * dx + dy * dy) || 1;
      const rs = (RADIUS[l.s.label] || 9) + 1, rt = (RADIUS[l.t.label] || 9) + 3;
      l.line.setAttribute("x1", (l.s.x + dx / d * rs).toFixed(1)); l.line.setAttribute("y1", (l.s.y + dy / d * rs).toFixed(1));
      l.line.setAttribute("x2", (l.t.x - dx / d * rt).toFixed(1)); l.line.setAttribute("y2", (l.t.y - dy / d * rt).toFixed(1));
      if (l.text) { l.text.setAttribute("x", ((l.s.x + l.t.x) / 2).toFixed(1)); l.text.setAttribute("y", ((l.s.y + l.t.y) / 2 - 4).toFixed(1)); }
    }
  }

  function kick(a = 1) {
    alpha = Math.max(alpha, a);
    if (reduce()) { for (let i = 0; i < 320 && alpha > 0.01; i++) tick(); draw(); fit(); return; }
    if (!raf) raf = requestAnimationFrame(loop);
  }
  let fitted = false;
  function loop() {
    for (let i = 0; i < 2; i++) tick();
    draw();
    if (!fitted && alpha < 0.35) { fit(); fitted = true; }
    raf = alpha > 0.008 ? requestAnimationFrame(loop) : 0;
    if (!raf && !fitted) { fit(); fitted = true; }
  }

  function fit() {
    if (!nodes.size) return;
    const { w, h } = size();
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const n of nodes.values()) { x0 = Math.min(x0, n.x); y0 = Math.min(y0, n.y); x1 = Math.max(x1, n.x); y1 = Math.max(y1, n.y); }
    const px = Math.min(110, w * 0.16), py = 44;
    const k = Math.min(1.6, Math.max(0.2, Math.min((w - px * 2) / (x1 - x0 || 1), (h - py * 2) / (y1 - y0 || 1))));
    tf = { k, x: w / 2 - (x0 + x1) / 2 * k, y: h / 2 - (y0 + y1) / 2 * k };
    applyTf();
  }

  function zoomAt(px, py, factor) {
    const k = Math.max(0.15, Math.min(4, tf.k * factor));
    tf.x = px - (px - tf.x) * (k / tf.k); tf.y = py - (py - tf.y) * (k / tf.k); tf.k = k;
    applyTf();
  }

  // --- selection --------------------------------------------------------------------------------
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
  function setFocal(ids) {
    focal = new Set(ids);
    for (const n of nodes.values()) n.g.classList.toggle("focal", focal.has(n.id));
    for (const l of links.values()) {
      const on = focal.has(l.s.id) && focal.has(l.t.id);
      l.line.classList.toggle("path", on);
      l.text?.classList.toggle("show", on);
    }
  }

  // --- pointer: drag nodes, pan background, wheel and pinch zoom ---------------------------------
  const pt = (ev) => { const r = svg.getBoundingClientRect(); return { x: ev.clientX - r.left, y: ev.clientY - r.top }; };
  let drag = null;
  const pointers = new Map();
  let pinch = null;

  function wireNode(n) {
    n.g.addEventListener("pointerdown", (ev) => {
      ev.stopPropagation();
      n.g.setPointerCapture(ev.pointerId);
      const p = pt(ev);
      drag = { n, sx: p.x, sy: p.y, moved: false };
      n.fixed = true;
    });
    n.g.addEventListener("pointermove", (ev) => {
      if (!drag || drag.n !== n) return;
      const p = pt(ev);
      if (Math.abs(p.x - drag.sx) + Math.abs(p.y - drag.sy) > 4) drag.moved = true;
      if (!drag.moved) return;
      n.x = (p.x - tf.x) / tf.k; n.y = (p.y - tf.y) / tf.k;
      draw(); kick(0.15);
    });
    n.g.addEventListener("pointerup", () => {
      if (!drag || drag.n !== n) return;
      if (!drag.moved) { n.fixed = false; select(n.id); }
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
    svg.setPointerCapture(ev.pointerId);
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), k: tf.k };
      drag = null;
    } else {
      drag = { pan: true, sx: ev.clientX, sy: ev.clientY, tx: tf.x, ty: tf.y, moved: false };
    }
  });
  svg.addEventListener("pointermove", (ev) => {
    if (!pointers.has(ev.pointerId)) return;
    pointers.set(ev.pointerId, pt(ev));
    if (pinch && pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      zoomAt((a.x + b.x) / 2, (a.y + b.y) / 2, (pinch.k * d / pinch.d) / tf.k);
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
  svg.addEventListener("wheel", (ev) => {
    ev.preventDefault();
    const p = pt(ev);
    zoomAt(p.x, p.y, Math.exp(-ev.deltaY * 0.0015));
  }, { passive: false });

  return {
    reset(rawNodes, rawRels, focalIds) { clear(); fitted = false; tf = { x: size().w / 2, y: size().h / 2, k: 1 }; applyTf(); const r = add(rawNodes, rawRels); setFocal(focalIds || []); return r; },
    add(rawNodes, rawRels, origin) { const r = add(rawNodes, rawRels, origin); setFocal(focal); if (selected != null) select(selected); return r; },
    select, fit,
    zoom(f) { const { w, h } = size(); zoomAt(w / 2, h / 2, f); },
    get size() { return nodes.size; },
    get relCount() { return links.size; },
    has: (id) => nodes.has(id),
    node: (id) => nodes.get(id),
    degreeShown: (id) => [...links.values()].filter((l) => l.s.id === id || l.t.id === id).length,
  };
}
