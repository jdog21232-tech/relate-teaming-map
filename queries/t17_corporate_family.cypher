// T17 Business units in a firm's corporate family (Family nodes group firms that report the same parent UEI)
// param: firm = ["FYHNA5WC8XD7"]
MATCH (me:Recipient) WHERE me.key IN $firm
MATCH (me)-[:IN_FAMILY]->(f:Family)<-[:IN_FAMILY]-(m:Recipient)
WITH f, m, collect(DISTINCT me)[0] AS me,
     COUNT { (m)<-[:AWARDED_TO]-(:Award) } AS primes, COUNT { (m)<-[:SUBAWARDED_TO]-(:Subaward) } AS subs,
     COUNT { (m)-[:TEAMED_WITH]->(:Recipient) } AS partners
WITH f, m, me, primes, subs, partners, m.name + ' (' + coalesce(m.city + ', ', '') + coalesce(m.state, '?') + ')' AS unit
RETURN unit AS answer, primes AS measure,
       [toString(primes) + ' prime awards', toString(subs) + ' subawards won', 'subs to ' + toString(partners) + ' firms'] AS detail,
       [me.name, 'family: ' + f.name, unit] AS path
ORDER BY measure DESC, answer
