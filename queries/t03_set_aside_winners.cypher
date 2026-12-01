// T03 Which set-aside awards are out there for firms like mine?
// Awards set aside for given programs (e.g. SBA, 8AN, WOSB, SDVOSBC, HZC) in a state: buyer office, winner, dollars.
// param: state = "NE"
// param: set_asides = ["SBA", "8AN", "WOSB", "SDVOSBC", "HZC"]
MATCH (sa:SetAside)<-[:SET_ASIDE_FOR]-(a:Award {stub: false})-[:PERFORMED_IN]->(:Place)-[:PART_OF*0..1]->(:Place {key: $state})
WHERE sa.code IN $set_asides
MATCH (a)-[:AWARDED_TO]->(r:Recipient), (a)-[:AWARDED_BY]->(o:Office)-[:PART_OF]->(sub:SubAgency), (a)-[:CLASSIFIED_AS]->(n:NAICS)
RETURN sa.code AS set_aside, sub.name AS buyer, o.name AS office, r.name AS winner, n.code AS naics,
       a.piid AS award, round(a.obligated) AS dollars, a.url AS check_url
ORDER BY dollars DESC LIMIT 15
