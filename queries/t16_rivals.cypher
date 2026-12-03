// T16 Who are my rivals? Firms that sub to the same primes I do
// param: firm = ["SC8LMLWA6H51"]
MATCH (me:Recipient) WHERE me.key IN $firm
MATCH p = (me)<-[:TEAMED_WITH]-(prime:Recipient)-[:TEAMED_WITH]->(rival:Recipient)
WHERE NOT rival.key IN $firm
WITH rival, count(DISTINCT prime) AS shared, collect(DISTINCT prime.name)[0..3] AS primes, collect(p)[0] AS p
RETURN rival.name AS answer, shared AS measure, primes AS detail, [x IN nodes(p) | x.name] AS path
ORDER BY measure DESC, answer LIMIT 15
