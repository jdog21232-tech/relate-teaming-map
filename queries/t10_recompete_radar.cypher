// T10 Which contracts end soon, who holds them, and who are their subs? (recompete radar)
// Prime awards in a state and NAICS whose period of performance ends between $from and $to (ISO dates).
// param: naics = "541519"
// param: state = "SD"
// param: from = "2026-12-01"
// param: to = "2027-06-30"
MATCH (:NAICS {code: $naics})<-[:CLASSIFIED_AS]-(a:Award {stub: false})-[:PERFORMED_IN]->(:Place)-[:PART_OF*0..1]->(:Place {key: $state})
WHERE a.end_date >= $from AND a.end_date <= $to
MATCH (a)-[:AWARDED_TO]->(inc:Recipient), (a)-[:AWARDED_BY]->(o:Office)-[:PART_OF]->(sa:SubAgency)
OPTIONAL MATCH (a)-[:HAS_SUBAWARD]->(:Subaward)-[:SUBAWARDED_TO]->(sub:Recipient)
RETURN a.end_date AS ends, sa.name AS buyer, inc.name AS incumbent, a.piid AS award,
       round(a.potential_value) AS potential_value, collect(DISTINCT sub.name) AS known_subs, a.url AS check_url
ORDER BY potential_value DESC LIMIT 15
