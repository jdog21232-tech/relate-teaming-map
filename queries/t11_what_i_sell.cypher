// T11 I sell <words>. Who buys it here, and who wins it? (full-text over award descriptions)
// The 300 awards whose description best matches the words, kept if performed in the state, grouped by buyer.
// param: term = "cybersecurity"
// param: state = "NE"
MATCH (a:Award)
SEARCH a IN (FULLTEXT INDEX award_text FOR $term LIMIT 300)
MATCH (a)-[:PERFORMED_IN]->(:Place)-[:PART_OF*0..1]->(:Place {key: $state})
MATCH p = (ag:Agency)<-[:PART_OF]-(sa:SubAgency)<-[:PART_OF]-(:Office)<-[:AWARDED_BY]-(a)-[:AWARDED_TO]->(r:Recipient)
WITH sa, ag, count(DISTINCT a) AS awards, round(sum(a.obligated)) AS dollars, collect(DISTINCT r.name)[0..5] AS winners,
     collect(a.description)[0] AS example_work, collect(p)[0] AS example
RETURN sa.name AS buyer, ag.name AS department, awards, dollars, winners, example_work,
       [x IN nodes(example) | coalesce(x.name, x.piid)] AS proof_path
ORDER BY awards DESC, dollars DESC LIMIT 10
