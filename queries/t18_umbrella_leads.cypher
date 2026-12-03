// T18 Other orders under the umbrella contracts (IDIQ, BPA: Vehicle nodes) a firm already subs on, by the same prime
// param: firm = ["ZVNBME5ANF88"]
MATCH (me:Recipient) WHERE me.key IN $firm
MATCH (me)<-[:SUBAWARDED_TO]-(:Subaward)<-[:HAS_SUBAWARD]-(mine:Award)-[:UNDER]->(v:Vehicle)
WITH DISTINCT me, v, mine
MATCH (v)<-[:UNDER]-(o:Award)-[:AWARDED_TO]->(pr:Recipient)
WHERE NOT EXISTS { (o)-[:HAS_SUBAWARD]->(:Subaward)-[:SUBAWARDED_TO]->(m2:Recipient) WHERE m2.key IN $firm }
WITH me, v, pr, collect(DISTINCT mine.piid)[0] AS via, collect(DISTINCT o) AS os
WITH me, v, pr, via, os, reduce(t = 0.0, x IN os | t + coalesce(x.obligated, 0.0)) AS dollars
RETURN v.piid AS answer, size(os) AS measure,
       ['prime: ' + pr.name, 'you already sub on order ' + via, '$' + toString(toInteger(dollars)) + ' obligated on the others'] AS detail,
       [me.name, 'order ' + via, 'umbrella ' + v.piid, toString(size(os)) + ' other orders'] AS path
ORDER BY measure DESC, answer LIMIT 15
