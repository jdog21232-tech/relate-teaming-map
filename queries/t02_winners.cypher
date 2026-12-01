// T02 Who already wins it?
// Top prime winners for a NAICS code in a state, with the set-asides they won under and their size flag.
// param: naics = "541330"
// param: state = "MN"
MATCH (:NAICS {code: $naics})<-[:CLASSIFIED_AS]-(a:Award {stub: false})-[:PERFORMED_IN]->(:Place)-[:PART_OF*0..1]->(:Place {key: $state})
MATCH (a)-[:AWARDED_TO]->(r:Recipient)
OPTIONAL MATCH (a)-[:SET_ASIDE_FOR]->(sa:SetAside)
WITH r, count(DISTINCT a) AS awards, sum(a.obligated) AS dollars, collect(DISTINCT sa.code) AS set_asides, collect(a.piid)[0..3] AS example_awards
RETURN r.name AS winner, r.small_business AS small_business, awards, round(dollars) AS dollars, set_asides, example_awards
ORDER BY awards DESC, dollars DESC LIMIT 10
