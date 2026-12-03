// Teaming Map in the browser: load web/data/slice.json into an in-memory Relate database (WASM) and query it.
// Shared by index.html and the Node smoke test (web/smoke.mjs). Relate's own Cypher runs here; nothing is faked.
import init, { RelateDb } from "./vendor/relate-wasm/relate.js";

const KEY = { Award: "key", Subaward: "key", Recipient: "key", Office: "key", SubAgency: "key", Agency: "key", Place: "key", Family: "key", Vehicle: "key" };

function exec(db, cypher, params) {
  const r = JSON.parse(db.execute(cypher, params ? JSON.stringify(params) : null));
  if (r.error) throw new Error(`${r.error}\n${cypher}`);
  return r;
}
function run(db, cypher, params) {
  return exec(db, cypher, params).rows;
}

// Derived links, built in the browser right after loading, with the same Cypher as teaming/import.py DERIVE
// (tests/test_derive.py keeps the two equal). TEAMED_WITH: one link per prime -> sub pair. Family: firms that
// report the same parent company, where 2+ of them are present. Vehicle: the umbrella contract (IDV) that 2+ orders here share.
export const DERIVE = {
  TEAMED_WITH: `MATCH (p:Recipient)<-[:AWARDED_TO]-(a:Award)-[:HAS_SUBAWARD]->(s:Subaward)-[:SUBAWARDED_TO]->(b:Recipient)
WHERE p <> b
WITH p, b, count(DISTINCT s) AS subawards, count(DISTINCT a) AS awards, sum(coalesce(s.amount, 0.0)) AS dollars
CREATE (p)-[:TEAMED_WITH {subawards: subawards, awards: awards, dollars: dollars}]->(b)`,
  Family: `MATCH (r:Recipient) WHERE r.parent_uei IS NOT NULL
WITH r.parent_uei AS pu, collect(r) AS members, max(r.parent_name) AS pname
WHERE size(members) >= 2
CREATE (f:Family {key: pu, uei: pu, name: coalesce(pname, pu), members: size(members)})
WITH f, members UNWIND members AS m CREATE (m)-[:IN_FAMILY]->(f)`,
  Vehicle: `MATCH (a:Award) WHERE a.parent_piid IS NOT NULL AND size(split(a.key, '_')) = 6
WITH 'CONT_IDV_' + split(a.key, '_')[4] + '_' + split(a.key, '_')[5] AS vk, a.parent_piid AS piid, collect(a) AS orders
WHERE size(orders) >= 2
CREATE (v:Vehicle {key: vk, piid: piid, orders: size(orders), url: 'https://www.usaspending.gov/award/' + vk + '/'})
WITH v, orders UNWIND orders AS o CREATE (o)-[:UNDER]->(v)`,
};

export async function openGraph(slice, wasm) {
  await init(wasm ? { module_or_path: wasm } : undefined);
  const db = new RelateDb();
  for (const label of Object.keys(slice.nodes)) {
    run(db, `CREATE INDEX FOR (n:${label}) ON (n.${KEY[label]})`);
  }
  for (const [label, rows] of Object.entries(slice.nodes)) {
    for (let i = 0; i < rows.length; i += 1000) {
      run(db, `UNWIND $rows AS row CREATE (n:${label}) SET n = row`, { rows: rows.slice(i, i + 1000) });
    }
  }
  for (const g of slice.rels) {
    for (let i = 0; i < g.pairs.length; i += 1000) {
      run(db, `UNWIND $rows AS row MATCH (a:${g.from} {key: row[0]}), (b:${g.to} {key: row[1]}) CREATE (a)-[:${g.type}]->(b)`,
        { rows: g.pairs.slice(i, i + 1000) });
    }
  }
  for (const q of Object.values(DERIVE)) run(db, q);
  return db;
}

export function counts(db) {
  return {
    nodes: run(db, "MATCH (n) RETURN count(n) AS c")[0].c,
    rels: run(db, "MATCH ()-[r]->() RETURN count(r) AS c")[0].c,
  };
}

export function departments(db) {
  return run(db, "MATCH (g:Agency)<-[:PART_OF]-(:SubAgency)<-[:PART_OF]-(:Office)<-[:AWARDED_BY]-(:Award) " +
    "RETURN g.key AS code, g.name AS name, count(*) AS awards ORDER BY awards DESC");
}

// The question: which primes already subcontract to firms based in <state> (optionally: on <department>'s awards)?
export const PARTNERS = `
MATCH (sub:Recipient)-[:LOCATED_IN]->(:Place {key: $state})
MATCH (g:Agency)<-[:PART_OF]-(:SubAgency)<-[:PART_OF]-(:Office)<-[:AWARDED_BY]-(a:Award)-[:HAS_SUBAWARD]->(s:Subaward)-[:SUBAWARDED_TO]->(sub)
WHERE $agency IS NULL OR g.key = $agency
MATCH (a)-[:AWARDED_TO]->(prime:Recipient)
WITH prime, sub, count(DISTINCT s) AS subawards, sum(s.amount) AS dollars, collect(s.key)[0] AS example
RETURN prime.name AS prime, sub.name AS sub, subawards, dollars, example
ORDER BY subawards DESC, dollars DESC LIMIT 25`;

export function partners(db, state, agency) {
  return run(db, PARTNERS, { state, agency: agency || null });
}

// One answer's proof: the full contract path for one subaward.
export const PATH = `
MATCH p = (g:Agency)<-[:PART_OF]-(sa:SubAgency)<-[:PART_OF]-(o:Office)<-[:AWARDED_BY]-(a:Award)-[:HAS_SUBAWARD]->(s:Subaward {key: $key})-[:SUBAWARDED_TO]->(sub:Recipient)
MATCH (a)-[:AWARDED_TO]->(prime:Recipient)
OPTIONAL MATCH (sub)-[:LOCATED_IN]->(home:Place)
RETURN g.name AS agency, sa.name AS subagency, o.name AS office, a.key AS award_key, a.piid AS piid, a.url AS url, a.obligated AS obligated,
       prime.name AS prime, prime.key AS prime_key, sub.key AS sub_key, s.number AS number, s.amount AS amount, s.fy AS fy, sub.name AS sub,
       collect(DISTINCT home.key) AS home, sub.woman_owned AS woman_owned, sub.veteran_owned AS veteran_owned,
       sub.small_business AS small_business, length(p) AS hops`;

export function path(db, key) {
  return run(db, PATH, { key })[0];
}

// The teaming network around one answer (same Cypher as teaming/ask.py WARM_INTROS / RIVALS / FAMILY, one firm key;
// each list also returns the firm's key so a card can open its info panel, see FIRM below).
export const WARM_INTROS = `
MATCH (me:Recipient {key: $key})
MATCH (me)<-[:TEAMED_WITH]-(mine:Recipient)-[:TEAMED_WITH]->(peer:Recipient)<-[:TEAMED_WITH]-(target:Recipient)
WHERE peer <> me AND target <> me AND target <> mine AND NOT EXISTS { (target)-[:TEAMED_WITH]->(me) }
  AND NOT EXISTS { (me)<-[:TEAMED_WITH]-(x:Recipient) WHERE toUpper(replace(replace(x.name, '.', ''), ',', '')) = toUpper(replace(replace(target.name, '.', ''), ',', ''))
                   OR EXISTS { (x)-[:IN_FAMILY]->(:Family)<-[:IN_FAMILY]-(target) } }
WITH target, count(DISTINCT peer) AS introducers, collect([mine.name, peer.name])[0] AS via
RETURN target.name AS name, target.key AS key, introducers, via[0] AS mine, via[1] AS peer
ORDER BY introducers DESC, name LIMIT 8`;
export const RIVALS = `
MATCH (me:Recipient {key: $key})<-[:TEAMED_WITH]-(prime:Recipient)-[:TEAMED_WITH]->(rival:Recipient)
WHERE rival <> me
WITH rival, count(DISTINCT prime) AS shared, collect(DISTINCT prime.name)[0..2] AS primes
RETURN rival.name AS name, rival.key AS key, shared, primes
ORDER BY shared DESC, name LIMIT 8`;
export const FAMILY = `
MATCH (me:Recipient {key: $key})-[:IN_FAMILY]->(f:Family)<-[:IN_FAMILY]-(m:Recipient)
WITH f, m, COUNT { (m)-[:TEAMED_WITH]->(:Recipient) } AS partners, COUNT { (m)<-[:AWARDED_TO]-(:Award) } AS awards
RETURN f.name AS family, f.members AS members, m.name AS name, m.key AS key, m.city AS city, m.state AS state, partners, awards
ORDER BY partners DESC, awards DESC, name LIMIT 8`;
// Same umbrella: the other orders placed under this answer's umbrella contract (key = the prime award), with the subs on each.
export const UMBRELLA = `
MATCH (a:Award {key: $key})-[:UNDER]->(v:Vehicle)<-[:UNDER]-(o:Award)-[:AWARDED_TO]->(p:Recipient)
WHERE o <> a
OPTIONAL MATCH (o)-[:HAS_SUBAWARD]->(s:Subaward)-[:SUBAWARDED_TO]->(b:Recipient)
WITH v, o, p, count(DISTINCT s) AS subawards, sum(s.amount) AS subbed, collect(DISTINCT b.name)[0..3] AS subs
RETURN v.piid AS vehicle, v.orders AS orders, v.url AS vehicle_url, o.piid AS piid, o.url AS url, o.description AS work,
       o.obligated AS obligated, p.name AS prime, subawards, subbed, subs
ORDER BY subawards DESC, obligated DESC LIMIT 8`;
export const network = (db, subKey, primeKey, awardKey) => ({
  intros: run(db, WARM_INTROS, { key: subKey }),
  rivals: run(db, RIVALS, { key: subKey }),
  family: run(db, FAMILY, { key: primeKey }),
  umbrella: awardKey ? run(db, UMBRELLA, { key: awardKey }) : [],
});

// Info panel for one firm card in the teaming network ($key = that firm). Only what the graph holds: the firm's own
// record, its prime and sub work in this slice, and the TEAMED_WITH links that connect it to the selected answer
// ($me = the selected subcontractor, $prime = the selected prime). The public award data has no email, phone or contact person.
export const FIRM = {
  profile: `
MATCH (r:Recipient {key: $key})
RETURN r.name AS name, r.uei AS uei, r.city AS city, r.state AS state, r.parent_name AS parent, r.parent_uei AS parent_uei,
       r.small_business AS small_business, r.woman_owned AS woman_owned, r.veteran_owned AS veteran_owned, r.sdvosb AS sdvosb,
       r.minority_owned AS minority_owned, r.sba_8a AS sba_8a, r.hubzone AS hubzone`,
  prime: `
MATCH (r:Recipient {key: $key})<-[:AWARDED_TO]-(a:Award)
WITH a ORDER BY coalesce(a.obligated, 0.0) DESC
RETURN count(a) AS awards, sum(a.obligated) AS obligated, min(a.start_date) AS first, max(a.end_date) AS last,
       collect(DISTINCT a.naics)[0..3] AS naics, collect(a.piid)[0] AS top_piid, collect(a.url)[0] AS top_url`,
  hired: `
MATCH (r:Recipient {key: $key})-[t:TEAMED_WITH]->(b:Recipient)
RETURN count(b) AS subs, sum(t.subawards) AS subawards, sum(t.dollars) AS dollars`,
  sub: `
MATCH (r:Recipient {key: $key})<-[:SUBAWARDED_TO]-(s:Subaward)<-[:HAS_SUBAWARD]-(a:Award)-[:AWARDED_TO]->(p:Recipient)
WITH s, a, p ORDER BY coalesce(s.amount, 0.0) DESC
RETURN count(DISTINCT s) AS subawards, sum(s.amount) AS dollars, count(DISTINCT p) AS primes,
       min(s.action_date) AS first, max(s.action_date) AS last, collect(DISTINCT a.naics)[0..3] AS naics,
       collect(a.piid)[0] AS top_piid, collect(a.url)[0] AS top_url`,
  agencies: `
MATCH (r:Recipient {key: $key})<-[:AWARDED_TO]-(a:Award)-[:AWARDED_BY]->()-[:PART_OF*1..2]->(g:Agency)
RETURN g.name AS agency, 'prime' AS role, count(DISTINCT a) AS n
UNION ALL
MATCH (r:Recipient {key: $key})<-[:SUBAWARDED_TO]-(s:Subaward)<-[:HAS_SUBAWARD]-(:Award)-[:AWARDED_BY]->()-[:PART_OF*1..2]->(g:Agency)
RETURN g.name AS agency, 'sub' AS role, count(DISTINCT s) AS n`,
  // Warm intro: every partner who subs for one of your primes and for this firm (same filter as WARM_INTROS).
  intros: `
MATCH (me:Recipient {key: $me})<-[mt:TEAMED_WITH]-(mine:Recipient)-[pt:TEAMED_WITH]->(peer:Recipient)<-[tt:TEAMED_WITH]-(target:Recipient {key: $key})
WHERE peer <> me AND target <> mine
RETURN peer.name AS peer, peer.key AS peer_key, peer.uei AS peer_uei, peer.city AS city, peer.state AS state,
       mine.name AS mine, mt.subawards AS mine_you, mt.dollars AS mine_you_dollars,
       pt.subawards AS mine_peer, pt.dollars AS mine_peer_dollars, tt.subawards AS target_peer, tt.dollars AS target_peer_dollars
ORDER BY tt.dollars DESC, peer, mine`,
  // Rival: the primes you both sub for, with each side's subawards and dollars.
  rivals: `
MATCH (me:Recipient {key: $me})<-[a:TEAMED_WITH]-(prime:Recipient)-[b:TEAMED_WITH]->(rival:Recipient {key: $key})
RETURN prime.name AS prime, a.subawards AS yours, a.dollars AS your_dollars, b.subawards AS theirs, b.dollars AS their_dollars
ORDER BY b.dollars DESC, prime`,
  // Sister unit: the shared parent company, and whether this unit has subbed work to you itself.
  family: `
MATCH (p:Recipient {key: $prime})-[:IN_FAMILY]->(f:Family)<-[:IN_FAMILY]-(m:Recipient {key: $key})
RETURN f.name AS family, f.uei AS family_uei, f.members AS members, p.name AS prime, p.uei AS prime_uei, p.city AS prime_city, p.state AS prime_state,
       EXISTS { (m)-[:TEAMED_WITH]->(:Recipient {key: $me}) } AS subs_you`,
};
export function firm(db, key, { kind, me, prime } = {}) {
  const t0 = performance.now();
  const one = (q, p) => run(db, q, p)[0] || {};
  const out = {
    profile: one(FIRM.profile, { key }),
    prime: one(FIRM.prime, { key }),
    hired: one(FIRM.hired, { key }),
    sub: one(FIRM.sub, { key }),
    agencies: run(db, FIRM.agencies, { key }).sort((a, b) => b.n - a.n || a.agency.localeCompare(b.agency)),
    link: FIRM[kind] ? run(db, FIRM[kind], { key, me: me ?? null, prime: prime ?? null }) : [],
  };
  const cypher = ["profile", "prime", "hired", "sub", "agencies", kind].filter((k) => FIRM[k]).map((k) => `// ${k}:` + FIRM[k]).join("\n\n");
  return { ...out, ms: performance.now() - t0, cypher };
}

// The graph behind one answer (a prime -> sub pair, picked by one of its subawards): the full contract path,
// the other subawards on the same prime -> sub pair, and both firms' home states. Every branch is fixed-length
// and the pair branch is capped, so this never walks an unbounded variable-length path.
export const GRAPH = `
MATCH p = (:Agency)<-[:PART_OF]-(:SubAgency)<-[:PART_OF]-(:Office)<-[:AWARDED_BY]-(:Award)-[:HAS_SUBAWARD]->(:Subaward {key: $key})-[:SUBAWARDED_TO]->(:Recipient)
RETURN p
UNION ALL
MATCH (s:Subaward {key: $key})<-[:HAS_SUBAWARD]-(:Award)-[:AWARDED_TO]->(prime:Recipient)
MATCH (s)-[:SUBAWARDED_TO]->(sub:Recipient)
MATCH p = (prime)<-[:AWARDED_TO]-(:Award)-[:HAS_SUBAWARD]->(:Subaward)-[:SUBAWARDED_TO]->(sub)
RETURN p LIMIT 40
UNION ALL
MATCH (:Subaward {key: $key})<-[:HAS_SUBAWARD]-(:Award)-[:AWARDED_TO]->(prime:Recipient)
MATCH p = (prime)-[:LOCATED_IN]->(:Place)
RETURN p
UNION ALL
MATCH (:Subaward {key: $key})-[:SUBAWARDED_TO]->(sub:Recipient)
MATCH p = (sub)-[:LOCATED_IN]->(:Place)
RETURN p`;

// One node's neighbours: exactly one hop, both directions, capped.
export const LABELS = ["Agency", "SubAgency", "Office", "Award", "Subaward", "Recipient", "Place"];
export const EXPAND_LIMIT = 40;
export const expandCypher = (label) => `
MATCH p = (n:${label} {key: $key})-[]-()
RETURN p LIMIT ${EXPAND_LIMIT}`;

// Turn rows of paths into {nodes: Map(id -> node), rels: Map(id -> rel)}.
function collectPaths(rows) {
  const nodes = new Map(), rels = new Map();
  for (const row of rows) {
    for (const v of Object.values(row)) {
      for (const el of Array.isArray(v) ? v : [v]) {
        if (el && el.kind === "node") nodes.set(el.id, el);
        else if (el && el.kind === "relationship") rels.set(el.id, el);
      }
    }
  }
  return { nodes, rels };
}

export function graph(db, key) {
  const t0 = performance.now();
  const r = exec(db, GRAPH, { key });
  const pathIds = (r.rows[0]?.p || []).filter((e) => e.kind === "node").map((e) => e.id);
  return { ...collectPaths(r.rows), pathIds, rows: r.rows.length, ms: performance.now() - t0, cypher: GRAPH.trim() };
}

export function expand(db, label, key) {
  if (!LABELS.includes(label)) throw new Error(`unknown label ${label}`);
  const cypher = expandCypher(label);
  const t0 = performance.now();
  const r = exec(db, cypher, { key });
  return { ...collectPaths(r.rows), rows: r.rows.length, ms: performance.now() - t0, cypher: cypher.trim(), capped: r.rows.length >= EXPAND_LIMIT };
}

// Live numbers for one node in the side panel (one read-only query per click; nothing is precomputed).
const BUYER = {
  Agency: "(n:Agency {key: $key})<-[:PART_OF]-(:SubAgency)<-[:PART_OF]-(:Office)<-[:AWARDED_BY]-(a:Award)",
  SubAgency: "(n:SubAgency {key: $key})<-[:PART_OF]-(:Office)<-[:AWARDED_BY]-(a:Award)",
  Office: "(n:Office {key: $key})<-[:AWARDED_BY]-(a:Award)",
};
export const STATS = {
  ...Object.fromEntries(Object.entries(BUYER).map(([label, m]) => [label, `
MATCH ${m}
WITH DISTINCT a
WITH collect(a) AS awards, sum(a.obligated) AS obligated
UNWIND awards AS a
MATCH (a)-[:AWARDED_TO]->(p:Recipient)
MATCH (a)-[:HAS_SUBAWARD]->(s:Subaward)-[:SUBAWARDED_TO]->(b:Recipient)
RETURN size(awards) AS awards, obligated, count(DISTINCT p) AS primes, count(DISTINCT s) AS subawards,
       sum(s.amount) AS subbed, count(DISTINCT b) AS subs`])),
  Award: `
MATCH (a:Award {key: $key})-[:AWARDED_TO]->(p:Recipient)
OPTIONAL MATCH (a)-[:HAS_SUBAWARD]->(s:Subaward)-[:SUBAWARDED_TO]->(b:Recipient)
RETURN p.name AS prime, count(DISTINCT s) AS subawards, sum(s.amount) AS subbed, count(DISTINCT b) AS subs`,
  Subaward: `
MATCH (s:Subaward {key: $key})<-[:HAS_SUBAWARD]-(a:Award)-[:AWARDED_TO]->(p:Recipient)
MATCH (s)-[:SUBAWARDED_TO]->(b:Recipient)
RETURN a.piid AS piid, a.url AS url, p.name AS prime, b.name AS sub`,
  Recipient: `
MATCH (r:Recipient {key: $key})
OPTIONAL MATCH (r)-[:IN_FAMILY]->(f:Family)
RETURN COUNT { (r)<-[:AWARDED_TO]-(:Award) } AS awards,
       COUNT { (r)-[:TEAMED_WITH]->(:Recipient) } AS subs,
       COUNT { (r)<-[:SUBAWARDED_TO]-(:Subaward) } AS subawards,
       COUNT { (r)<-[:TEAMED_WITH]-(:Recipient) } AS primes,
       f.name AS family, f.members AS members`,
  Place: `
MATCH (pl:Place {key: $key})
RETURN COUNT { (pl)<-[:LOCATED_IN]-(:Recipient) } AS firms`,
};
export function stats(db, label, key) {
  const cypher = STATS[label];
  if (!cypher) return null;
  const t0 = performance.now();
  const row = run(db, cypher, { key })[0] || {};
  return { row, ms: performance.now() - t0, cypher: cypher.trim() };
}
