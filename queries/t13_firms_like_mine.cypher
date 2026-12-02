// T13 Which primes already sub to firms like mine? (similarity plus connections in one query)
// A 17-number fingerprint per firm, built at query time from every award it is on (as prime or as sub), each number 0-1:
// share of its work in each of 8 NAICS codes, share bought by each of the 6 biggest departments, share won as prime,
// typical dollars per award (log10(avg $) / 9), and volume (log10(1 + awards) / 3). vector.similarity.cosine ranks the
// $k firms most like mine (only firms that have been a sub, so there is a prime to follow; Relate's cosine is rebounded
// to 0-1, and these fingerprints have no negative numbers, so scores run 0.5-1). Then the graph walks from each lookalike
// up to the primes that already subcontract to it: those primes are the teaming targets, each with its contract path.
// param: firm = ["SC8LMLWA6H51"]
// param: naics_dims = ["541511", "541512", "541519", "518210", "541330", "541611", "541690", "561210"]
// param: agency_dims = ["097", "075", "047", "036", "014", "012"]
// param: k = 5
MATCH (r:Recipient)
CALL {
  WITH r MATCH (r)<-[:AWARDED_TO]-(a:Award) RETURN a, a.obligated AS amt, 1 AS prime
  UNION ALL
  WITH r MATCH (r)<-[:SUBAWARDED_TO]-(s:Subaward)<-[:HAS_SUBAWARD]-(a:Award) RETURN a, s.amount AS amt, 0 AS prime
}
OPTIONAL MATCH (a)-[:CLASSIFIED_AS]->(nc:NAICS)
OPTIONAL MATCH (a)-[:AWARDED_BY]->()-[:PART_OF*1..2]->(ag:Agency)
WITH CASE WHEN r.key IN $firm THEN '' ELSE toUpper(r.name) END AS fid, r, amt, prime, nc.code AS naics, ag.code AS agency
WITH fid, collect(DISTINCT r) AS rs, collect(DISTINCT r.name)[0] AS name, count(*) AS n, sum(prime) AS primes,
     avg(coalesce(amt, 0.0)) AS avg_amt, collect(naics) AS naics, collect(agency) AS agencies
WITH fid, rs, name, n, primes,
     [c IN $naics_dims | toFloat(size([x IN naics WHERE x = c])) / n] +
     [c IN $agency_dims | toFloat(size([x IN agencies WHERE x = c])) / n] +
     [toFloat(primes) / n,
      CASE WHEN avg_amt <= 1 THEN 0.0 WHEN log10(avg_amt) / 9 > 1 THEN 1.0 ELSE log10(avg_amt) / 9 END,
      CASE WHEN log10(1 + n) / 3 > 1 THEN 1.0 ELSE log10(1 + n) / 3 END] AS fp
WITH collect({fid: fid, rs: rs, name: name, fp: fp, subs: n - primes}) AS firms
WITH [f IN firms WHERE f.fid = ''][0] AS me, firms
UNWIND firms AS other
WITH me, other WHERE other.fid <> '' AND other.subs > 0
WITH me, other, vector.similarity.cosine(me.fp, other.fp) AS sim
ORDER BY sim DESC LIMIT $k
UNWIND other.rs AS look
MATCH p = (:Agency)<-[:PART_OF]-(:SubAgency)<-[:PART_OF]-(:Office)<-[:AWARDED_BY]-(a:Award)-[:HAS_SUBAWARD]->(s:Subaward)-[:SUBAWARDED_TO]->(look)
MATCH (a)-[:AWARDED_TO]->(prime:Recipient)
WHERE NOT prime.key IN $firm
WITH prime.name AS prime, other.name AS lookalike, round(sim * 1000) / 1000 AS similarity, s, p,
     EXISTS { (prime)<-[:AWARDED_TO]-(:Award)-[:HAS_SUBAWARD]->(:Subaward)-[:SUBAWARDED_TO]->(m:Recipient) WHERE m.key IN $firm } AS yours
WITH prime, lookalike, similarity, count(DISTINCT s) AS subawards, collect(p)[0] AS p, max(CASE WHEN yours THEN 1 ELSE 0 END) = 1 AS already_subs_to_you
RETURN prime AS answer, lookalike AS partner, subawards AS measure,
       ['like your firm: ' + toString(similarity)] + CASE WHEN already_subs_to_you THEN ['already subs to you'] ELSE [] END AS detail,
       [x IN nodes(p) | coalesce(x.name, x.piid, x.number)] AS path
ORDER BY similarity DESC, measure DESC, answer
LIMIT 25
