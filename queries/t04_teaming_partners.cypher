// T04 Which primes already subcontract to firms based in my state? (teaming partners)
// Ranked by how many distinct local subcontractors they use, with one full proof path.
// param: state = "MN"
MATCH (sub:Recipient)-[:LOCATED_IN]->(:Place)-[:PART_OF*0..1]->(:Place {key: $state})
MATCH p = (ag:Agency)<-[:PART_OF]-(:SubAgency)<-[:PART_OF]-(:Office)<-[:AWARDED_BY]-(a:Award)-[:HAS_SUBAWARD]->(s:Subaward)-[:SUBAWARDED_TO]->(sub)
MATCH (a)-[:AWARDED_TO]->(prime:Recipient)
WITH prime, count(DISTINCT sub) AS local_subs, round(sum(s.amount)) AS sub_dollars, collect(DISTINCT sub.name)[0..3] AS some_subs, collect(p)[0] AS example
RETURN prime.name AS prime, local_subs, sub_dollars, some_subs,
       [x IN nodes(example) | coalesce(x.name, x.piid, x.number)] AS proof_path
ORDER BY local_subs DESC, sub_dollars DESC LIMIT 10
