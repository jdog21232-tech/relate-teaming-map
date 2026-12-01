// T09 Which local firms are both primes and subs? (firms that can team either way)
// Firms based in a state that win prime awards and also take subawards, with both counts.
// param: state = "SD"
MATCH (r:Recipient)-[:LOCATED_IN]->(:Place)-[:PART_OF*0..1]->(:Place {key: $state})
WITH DISTINCT r
WITH r, COUNT { (r)<-[:AWARDED_TO]-(:Award {stub: false}) } AS prime_awards, COUNT { (r)<-[:SUBAWARDED_TO]-(:Subaward) } AS subawards
WHERE prime_awards > 0 AND subawards > 0
RETURN r.name AS firm, r.uei AS uei, prime_awards, subawards
ORDER BY prime_awards + subawards DESC LIMIT 15
