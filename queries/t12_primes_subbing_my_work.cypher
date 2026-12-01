// T12 Which primes sub out work like mine to firms based in my state? (full-text over subaward descriptions)
// param: term = "engineering"
// param: state = "MN"
MATCH (s:Subaward)
SEARCH s IN (FULLTEXT INDEX subaward_text FOR $term LIMIT 500)
MATCH p = (a:Award)-[:HAS_SUBAWARD]->(s)-[:SUBAWARDED_TO]->(sub:Recipient)
WHERE EXISTS { (sub)-[:LOCATED_IN]->(:Place)-[:PART_OF*0..1]->(:Place {key: $state}) }
MATCH (a)-[:AWARDED_TO]->(prime:Recipient)
WITH prime, count(DISTINCT s) AS subawards, round(sum(s.amount)) AS dollars, collect(DISTINCT sub.name)[0..4] AS local_subs,
     collect(s.description)[0] AS example_work, collect(p)[0] AS example
RETURN prime.name AS prime, subawards, dollars, local_subs, example_work,
       [x IN nodes(example) | coalesce(x.name, x.piid, x.number)] AS proof_path
ORDER BY subawards DESC LIMIT 10
