// T07 Which buyers does a firm reach only through primes? (the "hidden" reach a prime-only search misses)
// Sub-agencies where the firm is a subcontractor but has never won a prime award, with the primes that bring it in.
// param: uei = "YZTLALWM4UC7"
MATCH (r:Recipient {uei: $uei})<-[:SUBAWARDED_TO]-(s:Subaward)<-[:HAS_SUBAWARD]-(a:Award)-[:AWARDED_BY]->(:Office)-[:PART_OF]->(sa:SubAgency)
WHERE NOT EXISTS { (sa)<-[:PART_OF]-(:Office)<-[:AWARDED_BY]-(:Award)-[:AWARDED_TO]->(r) }
MATCH (a)-[:AWARDED_TO]->(prime:Recipient)
RETURN sa.name AS sub_agency, collect(DISTINCT prime.name) AS via_primes, count(DISTINCT s) AS subawards, round(sum(s.amount)) AS dollars
ORDER BY dollars DESC
