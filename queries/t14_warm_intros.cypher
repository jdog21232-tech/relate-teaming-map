// T14 Which primes could I be introduced to, and who can introduce me? (teaming network, 3 hops over TEAMED_WITH)
// You subbed for a prime; a peer that subs for the same prime also subs for another prime you have never worked for.
// That peer is your warm introduction. TEAMED_WITH is derived at import from the full contract chain.
// param: firm = ["SC8LMLWA6H51"]
MATCH (me:Recipient) WHERE me.key IN $firm
MATCH p = (me)<-[:TEAMED_WITH]-(mine:Recipient)-[:TEAMED_WITH]->(peer:Recipient)<-[:TEAMED_WITH]-(target:Recipient)
WHERE NOT peer.key IN $firm AND NOT target.key IN $firm AND target <> mine
  AND NOT EXISTS { (target)-[:TEAMED_WITH]->(m2:Recipient) WHERE m2.key IN $firm }
  AND NOT EXISTS { (me)<-[:TEAMED_WITH]-(x:Recipient) WHERE toUpper(replace(replace(x.name, '.', ''), ',', '')) = toUpper(replace(replace(target.name, '.', ''), ',', ''))
                   OR EXISTS { (x)-[:IN_FAMILY]->(:Family)<-[:IN_FAMILY]-(target) } }
WITH target, count(DISTINCT peer) AS introducers, collect(DISTINCT peer.name)[0..3] AS via, collect(p)[0] AS p
RETURN target.name AS answer, introducers AS measure, ['ask: ' + via[0]] + CASE WHEN size(via) > 1 THEN ['or ' + via[1]] ELSE [] END AS detail,
       [x IN nodes(p) | x.name] AS path
ORDER BY measure DESC, answer LIMIT 15
