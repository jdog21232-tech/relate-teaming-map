// Firm info window for the teaming network: click (or Enter on) a card under Warm intros, Rivals or Prime's family.
// Everything shown comes from the Relate graph already loaded in the page (firm() in graph.js, a few read-only queries).
// The public award data has no email, phone or contact person, so the window says so instead of guessing; the only
// links are to public records built from ids the data holds (the award's USAspending.gov page).
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const num = (n) => Number(n || 0).toLocaleString("en-US");
const money = (n) => "$" + Math.round(n || 0).toLocaleString("en-US");
const plural = (n, one, many = one + "s") => `${num(n)} ${n === 1 ? one : many}`;
const date = (s) => {
  if (!s) return "";
  const d = new Date(String(s).slice(0, 10) + "T00:00:00");
  return isNaN(d) ? String(s) : d.toLocaleDateString("en-US", { year: "numeric", month: "short" });
};
const span = (a, b) => (a && b ? `${date(a)} to ${date(b)}` : date(a || b));
const plain = (s) => String(s ?? "").replace(/\.$/, "");
const CERTS = { small_business: "small business", woman_owned: "woman-owned", veteran_owned: "veteran-owned",
  sdvosb: "service-disabled veteran-owned", hubzone: "HUBZone", sba_8a: "SBA 8(a)", minority_owned: "minority-owned" };
const KINDS = { intros: "Warm intro", rivals: "Rival subcontractor", family: "Prime’s sister business unit" };

const row = (k, v) => (v === "" || v == null ? "" : `<dt>${esc(k)}</dt><dd>${v}</dd>`);
const section = (title, body) => (body ? `<section class="cd-sec"><h3>${esc(title)}</h3>${body}</section>` : "");
const ext = (url, text) => `<a href="${esc(url)}" target="_blank" rel="noopener">${esc(text)} <span aria-hidden="true">&#8599;</span></a>`;

// The connection between this firm and the selected answer, from the TEAMED_WITH links (subawards and dollars per pair).
function connection(kind, f, ctx) {
  const L = f.link, name = plain(f.profile.name), you = plain(ctx.meName);
  if (kind === "intros") {
    if (!L.length) return "";
    const peers = new Map();
    for (const r of L) { if (!peers.has(r.peer_key)) peers.set(r.peer_key, { ...r, via: [] }); peers.get(r.peer_key).via.push(r); }
    return `<p class="fp-p">${esc(name)} has not subbed work to ${esc(you)} in this data. ${plural(peers.size, "firm")} ` +
      `already sub${peers.size === 1 ? "s" : ""} for both ${esc(name)} and one of your primes:</p><ol class="cd-list">` +
      [...peers.values()].map((p) => `<li><b>${esc(plain(p.peer))}</b>` +
        `<span>${esc([p.city, p.state].filter(Boolean).join(", "))}</span>` +
        `<small>Subs for ${esc(name)}: ${plural(p.target_peer, "subaward")} · ${money(p.target_peer_dollars)}</small>` +
        p.via.map((v) => `<small>Subs for ${esc(plain(v.mine))}: ${plural(v.mine_peer, "subaward")} · ${money(v.mine_peer_dollars)}; ` +
          `${esc(plain(v.mine))} subs work to you: ${plural(v.mine_you, "subaward")} · ${money(v.mine_you_dollars)}</small>`).join("") +
        `</li>`).join("") + `</ol>`;
  }
  if (kind === "rivals") {
    if (!L.length) return "";
    return `<p class="fp-p">${esc(name)} and ${esc(you)} both sub for ${plural(L.length, "prime")}:</p><ol class="cd-list">` +
      L.map((r) => `<li><b>${esc(plain(r.prime))}</b>` +
        `<span>${esc(name)}: ${plural(r.theirs, "subaward")} · ${money(r.their_dollars)}</span>` +
        `<small>You: ${plural(r.yours, "subaward")} · ${money(r.your_dollars)}</small></li>`).join("") + `</ol>`;
  }
  if (kind === "family") {
    const r = L[0];
    if (!r) return "";
    const at = (city, state, uei) => [[city, state].filter(Boolean).join(", "), uei && `UEI ${uei}`].filter(Boolean).join(" · ");
    return `<p class="fp-p">This unit (${esc(at(f.profile.city, f.profile.state, f.profile.uei))}) and your prime, ${esc(plain(r.prime))} ` +
      `(${esc(at(r.prime_city, r.prime_state, r.prime_uei))}), report the same parent company.</p><dl class="cd-dl">` +
      row("Parent company", esc(r.family)) + row("Parent UEI", `<code>${esc(r.family_uei)}</code>`) +
      row("Units in this slice", esc(num(r.members))) +
      row("Subs work to you itself", r.subs_you ? "Yes" : "Not in this data") + `</dl>`;
  }
  return "";
}

function reach(kind, f, ctx) {
  const p = f.profile, home = [p.city, p.state].filter(Boolean).join(", ");
  const links = [];
  if (f.prime.top_url) links.push(`<li>${ext(f.prime.top_url, `Their largest prime award here, ${f.prime.top_piid}, on USAspending.gov`)}</li>`);
  if (f.sub.top_url) links.push(`<li>${ext(f.sub.top_url, `The prime award behind their largest subaward, ${f.sub.top_piid}, on USAspending.gov`)}</li>`);
  let route = "";
  if (kind === "intros" && f.link.length) route = `Ask a partner listed above for an introduction; each one already subs for ${esc(plain(p.name))}.`;
  if (kind === "rivals" && f.link.length) route = `${f.link.length === 1 ? "Shared prime" : "Shared primes"}: ${esc(f.link.map((r) => plain(r.prime)).join("; "))}.`;
  if (kind === "family" && f.link[0]) route = `Same parent company as your prime, ${esc(plain(f.link[0].prime))}, which already subs work to you.`;
  return `<p class="fp-p fp-none">No contact details (email, phone or named people) in the public award data. What it does hold:</p>` +
    `<dl class="cd-dl">` +
    row("UEI", p.uei ? `<code>${esc(p.uei)}</code>` : "None on file") +
    row("Based in", esc(home) || "Not on file") +
    (p.parent_uei && p.parent_uei !== p.uei ? row("Parent company", esc(p.parent)) : "") +
    row("Route", route) + `</dl>` +
    (links.length ? `<ul class="fp-links">${links.join("")}</ul>` : "");
}

function profile(f) {
  const p = f.profile, flags = Object.keys(CERTS).filter((k) => p[k] === true).map((k) => CERTS[k]);
  const naics = [...new Set([...(f.prime.naics || []), ...(f.sub.naics || [])])].filter(Boolean);
  const ag = (role, unit, units) => f.agencies.filter((a) => a.role === role).map((a) => `${esc(a.agency)} (${plural(a.n, unit, units)})`).join("; ");
  return `<dl class="cd-dl">` +
    row("Prime work for", ag("prime", "award with subcontracts", "awards with subcontracts")) +
    row("Sub work on awards from", ag("sub", "subaward")) +
    row("NAICS on their awards (top 3)", naics.map(esc).join("<br>")) +
    row("Those prime awards run", esc(span(f.prime.first, f.prime.last))) +
    row("Subawards dated", esc(span(f.sub.first, f.sub.last))) +
    row("Business type", flags.length ? esc(flags.join(", ")) : "Not reported in this data") + `</dl>`;
}

const tile = (big, label, small) => `<li><b>${esc(big)}</b><span>${esc(label)}</span>${small ? `<small>${esc(small)}</small>` : ""}</li>`;
export function renderFirm(f, ctx) {
  const kind = ctx.kind, p = f.profile;
  const stats = `<ul class="fp-stats" aria-label="In this data">` +
    tile(num(f.prime.awards), f.prime.awards === 1 ? "prime award with subcontracts" : "prime awards with subcontracts", f.prime.awards ? money(f.prime.obligated) + " obligated" : "") +
    tile(num(f.hired.subs), f.hired.subs === 1 ? "subcontractor hired" : "subcontractors hired", f.hired.subs ? `${plural(f.hired.subawards, "subaward")} · ${money(f.hired.dollars)}` : "") +
    tile(num(f.sub.subawards), f.sub.subawards === 1 ? "subaward won" : "subawards won", f.sub.subawards ? `${money(f.sub.dollars)} from ${plural(f.sub.primes, "prime")}` : "") +
    `</ul>`;
  return stats + `<div class="cd-grid">` +
    section(`Connection to ${plain(ctx.meName)}`, connection(kind, f, ctx)) +
    section("How to reach them", reach(kind, f, ctx)) +
    section("Their work in this data", profile(f)) + `</div>` +
    `<p class="cd-foot">From the Relate graph in this page in ${f.ms < 1 ? "under 1" : f.ms.toFixed(1)} ms (read-only Cypher, no outside request). ` +
    `Counts cover the slice this page loads: prime awards that reported subcontracts, and those subcontracts, with actions in FY2024 to ` +
    `FY2026 on IT, engineering, consulting and facilities work tied to SD, MN, IA, NE and ND. Award dates can run outside those years. ` +
    `The full store (<code>store/teaming.rl</code>) also holds prime awards without subcontracts.</p>` +
    `<details class="cy"><summary>Cypher for this window</summary><pre>${esc(f.cypher)}</pre></details>`;
}

let dlg, opener = null;
function ensureDialog() {
  if (dlg) return dlg;
  dlg = document.createElement("dialog");
  dlg.className = "cd fp";
  dlg.setAttribute("aria-labelledby", "fp-title");
  dlg.innerHTML = `<div class="cd-head"><div><p class="cd-kind" id="fp-kind"></p><h2 id="fp-title"></h2><p class="fp-where" id="fp-where"></p></div>
    <button type="button" class="cd-x" aria-label="Close firm details"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div>
    <div class="cd-body" id="fp-body"></div>`;
  document.body.append(dlg);
  dlg.querySelector(".cd-x").addEventListener("click", () => dlg.close());
  dlg.addEventListener("click", (ev) => { if (ev.target === dlg) dlg.close(); });  // click on the backdrop
  dlg.addEventListener("close", () => { opener?.focus?.(); opener = null; });  // Esc also lands here
  return dlg;
}

// f: the result of firm() in graph.js. ctx: {kind, meName}. from: the card that opened it (focus returns there).
export function openFirm(f, ctx, from) {
  const d = ensureDialog();
  opener = from || null;
  d.querySelector("#fp-kind").textContent = `${KINDS[ctx.kind] || "Firm"} · from the Relate graph`;
  d.querySelector("#fp-title").textContent = f.profile.name || "";
  d.querySelector("#fp-where").textContent = [[f.profile.city, f.profile.state].filter(Boolean).join(", "), f.profile.uei && `UEI ${f.profile.uei}`].filter(Boolean).join(" · ");
  d.querySelector("#fp-body").innerHTML = renderFirm(f, ctx);
  d.querySelector("#fp-body").scrollTop = 0;
  if (!d.open) d.showModal();
  d.querySelector(".cd-x").focus();
}
