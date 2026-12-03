// Contract details window: on request, reads one contract from USAspending.gov's public API (no key, open CORS) and
// shows what the graph does not store (how it was bought, pricing, place of work, changes, latest subawards).
// It is extra context only: every answer, path and network on the page still comes from the Relate graph.
// One click = up to three read-only GET/POST requests to api.usaspending.gov; nothing is sent about the viewer.
const API = "https://api.usaspending.gov/api/v2";
const TIMEOUT_MS = 12000;
const cache = new Map();

const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const money = (n) => (n == null || n === "" ? "" : (n < 0 ? "-$" : "$") + Math.abs(Math.round(n)).toLocaleString("en-US"));
const date = (s) => {
  if (!s) return "";
  const d = new Date(String(s).slice(0, 10) + "T00:00:00");
  return isNaN(d) ? String(s) : d.toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" });
};
const cap = (s) => {
  if (!s) return "";
  const t = String(s).toLowerCase().replace(/\b(\w)/g, (m) => m.toUpperCase());
  return t.replace(/\b(Dod|Usa|Idc|Idv|Bpa|Gsa|Fss|Naics|Psc|Sba|Llc|Inc|It|Us)\b/g, (m) => m.toUpperCase());
};
export const awardIdFromUrl = (url) => (String(url || "").match(/\/award\/([^/?#]+)/) || [])[1] || "";

async function getJson(url, body, signal) {
  const r = await fetch(url, body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal } : { signal });
  if (!r.ok) throw new Error(`USAspending answered ${r.status}`);
  return r.json();
}
async function load(id) {
  if (cache.has(id)) return cache.get(id);
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
  const t0 = performance.now();
  try {
    const [award, tx, subs] = await Promise.all([
      getJson(`${API}/awards/${encodeURIComponent(id)}/`, null, ctl.signal),
      getJson(`${API}/transactions/`, { award_id: id, limit: 5, page: 1, sort: "action_date", order: "desc" }, ctl.signal).catch(() => null),
      getJson(`${API}/subawards/`, { award_id: id, limit: 5, page: 1, sort: "action_date", order: "desc" }, ctl.signal).catch(() => null),
    ]);
    const out = { award, tx: tx?.results || [], subs: subs?.results || [], ms: performance.now() - t0 };
    cache.set(id, out);
    return out;
  } finally { clearTimeout(timer); }
}

const row = (k, v) => (v === "" || v == null ? "" : `<dt>${esc(k)}</dt><dd>${v}</dd>`);
const section = (title, body) => (body ? `<section class="cd-sec"><h3>${esc(title)}</h3>${body}</section>` : "");
const dl = (rows) => { const r = rows.join(""); return r ? `<dl class="cd-dl">${r}</dl>` : ""; };

function render({ award: a, tx, subs, ms }, url) {
  const c = a.latest_transaction_contract_data || {};
  const pop = a.place_of_performance || {}, per = a.period_of_performance || {}, parent = a.parent_award || {};
  const fund = a.funding_agency || {}, buy = a.awarding_agency || {};
  const offers = c.number_of_offers_received;
  const place = [cap(pop.city_name), pop.state_code].filter(Boolean).join(", ");
  const overview = dl([
    row("Type", esc(cap(a.type_description))),
    row("Prime", esc(a.recipient?.recipient_name)),
    row("Signed", esc(date(a.date_signed))),
    row("Runs", per.start_date ? esc(`${date(per.start_date)} to ${date(per.end_date)}`) : ""),
    row("Obligated so far", esc(money(a.total_obligation))),
    row("Value with all options", esc(money(a.base_and_all_options))),
    row("Under contract", parent.piid ? esc(`${parent.piid}${parent.type_of_idc_description ? " (" + cap(parent.type_of_idc_description) + ")" : parent.idv_type_description ? " (" + parent.idv_type_description + ")" : ""}`) : ""),
  ]);
  const bought = dl([
    row("Competition", esc(cap(c.extent_competed_description))),
    row("Offers received", offers != null && offers !== "" ? esc(offers) : ""),
    row("Procedure", esc(cap(c.solicitation_procedures_description))),
    row("Solicitation", esc(c.solicitation_identifier)),
    row("Pricing", esc(cap(c.type_of_contract_pricing_description))),
    row("Set-aside", c.type_set_aside_description && !/^NO SET ASIDE/i.test(c.type_set_aside_description) ? esc(cap(c.type_set_aside_description)) : ""),
    row("Posted publicly", c.fed_biz_opps_description ? esc(cap(c.fed_biz_opps_description)) : ""),
  ]);
  const where = dl([
    row("Work happens in", place ? esc(place + (pop.county_name ? ` (${cap(pop.county_name)} County)` : "") + (pop.congressional_code ? `, district ${pop.congressional_code}` : "")) : ""),
    row("Bought by", esc([buy.subtier_agency?.name, buy.office_agency_name].filter(Boolean).join(" · "))),
    row("Paid by", esc([fund.subtier_agency?.name, fund.office_agency_name].filter(Boolean).join(" · "))),
    row("Industry (NAICS)", a.naics_hierarchy?.base_code?.code ? esc(`${a.naics_hierarchy.base_code.code} ${cap(a.naics_hierarchy.base_code.description)}`) : ""),
    row("Product / service", a.psc_hierarchy?.base_code?.code ? esc(`${a.psc_hierarchy.base_code.code} ${cap(a.psc_hierarchy.base_code.description)}`) : ""),
  ]);
  const subPlan = c.subcontracting_plan_description && !/NOT REQUIRED|^NONE/i.test(c.subcontracting_plan_description) ? cap(c.subcontracting_plan_description) : "";
  const subsBody = dl([
    row("Subawards reported", a.subaward_count != null ? esc(Number(a.subaward_count).toLocaleString("en-US")) : ""),
    row("Subcontracted", esc(money(a.total_subaward_amount))),
    row("Subcontracting plan", esc(subPlan)),
  ]) + (subs.length ? `<p class="cd-h4">Latest subawards</p><ol class="cd-list">${subs.map((s) =>
    `<li><b>${esc(s.recipient_name)}</b><span>${esc(date(s.action_date))} · ${esc(money(s.amount))}</span>${s.description ? `<small>${esc(cap(s.description))}</small>` : ""}</li>`).join("")}</ol>` : "");
  const changes = tx.length ? `<ol class="cd-list">${tx.map((t) =>
    `<li><b>${esc(t.modification_number && t.modification_number !== "0" ? "Change " + t.modification_number : "Original award")}</b><span>${esc(date(t.action_date))} · ${esc(money(t.federal_action_obligation))}</span>` +
    `<small>${esc(cap(t.action_type_description || ""))}${t.description ? " · " + esc(cap(t.description)) : ""}</small></li>`).join("")}</ol>` : "";
  return `<p class="cd-sub">${esc(cap(a.description))}</p>
    <div class="cd-grid">
      ${section("Overview", overview)}${section("How it was bought", bought)}
      ${section("Who and where", where)}${section("Subcontracting", subsBody)}
      ${section("Recent changes", changes)}
    </div>
    <p class="cd-foot">Live from the USAspending.gov public API in ${Math.round(ms)} ms (no key). Extra context only: the answers, paths and
      network on this page come from the Relate graph. <a href="${esc(url)}" target="_blank" rel="noopener">Full contract page &#8599;</a></p>`;
}

function fallback(info, url, err) {
  return `<p class="cd-err">Could not reach USAspending.gov just now (${esc(err)}). Here is what the graph already holds for this contract.</p>
    <dl class="cd-dl">${row("Prime", esc(info.prime))}${row("Obligated", esc(money(info.obligated)))}${row("Work", esc(info.description))}</dl>
    <p class="cd-foot"><a href="${esc(url)}" target="_blank" rel="noopener">Open the contract on USAspending.gov &#8599;</a></p>`;
}

let dlg;
function ensureDialog() {
  if (dlg) return dlg;
  dlg = document.createElement("dialog");
  dlg.className = "cd";
  dlg.setAttribute("aria-labelledby", "cd-title");
  dlg.innerHTML = `<div class="cd-head"><div><p class="cd-kind">Contract details &middot; live from USAspending.gov</p><h2 id="cd-title"></h2></div>
    <button type="button" class="cd-x" aria-label="Close contract details"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div>
    <div class="cd-body" id="cd-body" aria-live="polite"></div>`;
  document.body.append(dlg);
  dlg.querySelector(".cd-x").addEventListener("click", () => dlg.close());
  dlg.addEventListener("click", (ev) => { if (ev.target === dlg) dlg.close(); });  // click on the backdrop
  return dlg;
}

// info: what the graph already has ({piid, prime, obligated, description}), shown if the API cannot be reached.
export async function openDetails(url, info = {}) {
  const id = awardIdFromUrl(url);
  if (!id) return;
  const d = ensureDialog();
  d.querySelector("#cd-title").textContent = `Contract ${info.piid || ""}`.trim();
  const body = d.querySelector("#cd-body");
  body.innerHTML = `<p class="cd-load"><span class="loader" aria-hidden="true"></span>Reading this contract from USAspending.gov&hellip;</p>`;
  if (!d.open) d.showModal();
  try {
    const data = await load(id);
    if (d.open) body.innerHTML = render(data, url);
  } catch (e) {
    if (d.open) body.innerHTML = fallback(info, url, e.name === "AbortError" ? "no answer in 12 s" : e.message);
  }
}
