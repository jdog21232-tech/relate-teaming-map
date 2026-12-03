// T15 Shortest chain of teaming partners from my firm to a target firm (shortestPath over TEAMED_WITH)
// param: me = ["SC8LMLWA6H51"]
// param: target = ["JCBMLGPE6Z71"]
MATCH (me:Recipient) WHERE me.key IN $me
MATCH (t:Recipient) WHERE t.key IN $target
MATCH p = shortestPath((me)-[:TEAMED_WITH*..6]-(t))
WITH t, p ORDER BY length(p) LIMIT 1
RETURN t.name AS answer, length(p) AS measure,
       ['via: ' + reduce(acc = '', x IN nodes(p)[1..-1] | acc + CASE WHEN acc = '' THEN '' ELSE ', then ' END + x.name)] AS detail, [x IN nodes(p) | x.name] AS path
