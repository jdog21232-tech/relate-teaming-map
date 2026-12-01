// T08 Which primes sub work like mine to firms in my state?
// Primes whose subcontracted prime awards carry my NAICS code and whose subs are based in my state.
// param: naics = "541512"
// param: state = "IA"
MATCH (n:NAICS {code: $naics})<-[:CLASSIFIED_AS]-(a:Award)-[:HAS_SUBAWARD]->(s:Subaward)-[:SUBAWARDED_TO]->(sub:Recipient)
      -[:LOCATED_IN]->(:Place)-[:PART_OF*0..1]->(:Place {key: $state})
MATCH (a)-[:AWARDED_TO]->(prime:Recipient), (a)-[:AWARDED_BY]->()-[:PART_OF*1..2]->(ag:Agency)
RETURN prime.name AS prime, collect(DISTINCT ag.name) AS for_departments, collect(DISTINCT sub.name)[0..5] AS local_subs,
       count(DISTINCT s) AS subawards, round(sum(s.amount)) AS dollars
ORDER BY subawards DESC LIMIT 10
