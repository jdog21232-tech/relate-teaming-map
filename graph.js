// Teaming Map in the browser: load web/data/slice.json into an in-memory Relate database (WASM) and query it.
// Shared by index.html and the Node smoke test (web/smoke.mjs). Relate's own Cypher runs here; nothing is faked.
import init, { RelateDb } from "./vendor/relate-wasm/relate.js";

const KEY = { Award: "key", Subaward: "key", Recipient: "key", Office: "key", SubAgency: "key", Agency: "key", Place: "key" };

function run(db, cypher, params) {
  const r = JSON.parse(db.execute(cypher, params ? JSON.stringify(params) : null));
  if (r.error) throw new Error(`${r.error}\n${cypher}`);
  return r.rows;
}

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
RETURN g.name AS agency, sa.name AS subagency, o.name AS office, a.piid AS piid, a.url AS url, a.obligated AS obligated,
       prime.name AS prime, s.number AS number, s.amount AS amount, s.fy AS fy, sub.name AS sub,
       collect(DISTINCT home.key) AS home, sub.woman_owned AS woman_owned, sub.veteran_owned AS veteran_owned,
       sub.small_business AS small_business, length(p) AS hops`;

export function path(db, key) {
  return run(db, PATH, { key })[0];
}
