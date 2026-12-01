// T05 For one buyer, who are the primes and which small / woman-owned / veteran-owned firms do they sub to?
// The whole chain agency -> office -> prime award -> subaward -> sub as the proof path.
// param: subagency = "5700"
MATCH p = (sa:SubAgency {code: $subagency})<-[:PART_OF]-(:Office)<-[:AWARDED_BY]-(a:Award)-[:HAS_SUBAWARD]->(s:Subaward)-[:SUBAWARDED_TO]->(sub:Recipient)
WHERE sub.woman_owned = true OR sub.veteran_owned = true OR sub.sdvosb = true OR sub.small_business = true
MATCH (a)-[:AWARDED_TO]->(prime:Recipient)
WITH prime, sub, count(s) AS subawards, round(sum(s.amount)) AS dollars, collect(p)[0] AS example,
     [f IN ['woman_owned', 'veteran_owned', 'sdvosb', 'small_business'] WHERE sub[f] = true] AS flags
RETURN prime.name AS prime, sub.name AS sub, flags, subawards, dollars,
       [x IN nodes(example) | coalesce(x.name, x.piid, x.number)] AS proof_path
ORDER BY dollars DESC LIMIT 15
