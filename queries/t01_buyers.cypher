// T01 Who buys what I sell here?
// Agencies buying a NAICS code with work performed in a state, ranked by dollars, with one proof path each.
// param: naics = "541512"
// param: state = "SD"
MATCH (n:NAICS {code: $naics})<-[:CLASSIFIED_AS]-(a:Award {stub: false})-[:PERFORMED_IN]->(:Place)-[:PART_OF*0..1]->(:Place {key: $state})
MATCH p = (a)-[:AWARDED_BY]->(:Office)-[:PART_OF]->(:SubAgency)-[:PART_OF]->(ag:Agency)
WITH ag, count(a) AS awards, sum(a.obligated) AS dollars, collect(p)[0] AS example
RETURN ag.name AS agency, awards, round(dollars) AS dollars,
       [x IN nodes(example) | coalesce(x.name, x.piid)] AS proof_path
ORDER BY dollars DESC LIMIT 10
