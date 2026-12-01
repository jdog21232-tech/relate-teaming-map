// T06 Where does one firm work, as prime and as sub?
// Every department a firm reaches, and in which role. (Two OPTIONAL MATCHes would multiply; CALL/UNION keeps them apart.)
// param: uei = "YZTLALWM4UC7"
MATCH (r:Recipient {uei: $uei})
CALL {
  WITH r MATCH (r)<-[:AWARDED_TO]-(a:Award)-[:AWARDED_BY]->()-[:PART_OF*1..2]->(ag:Agency) RETURN ag, 'prime' AS role, a
  UNION
  WITH r MATCH (r)<-[:SUBAWARDED_TO]-(:Subaward)<-[:HAS_SUBAWARD]-(a:Award)-[:AWARDED_BY]->()-[:PART_OF*1..2]->(ag:Agency) RETURN ag, 'sub' AS role, a
}
WITH ag, role, count(DISTINCT a) AS awards
RETURN ag.name AS department, collect(role + ': ' + toString(awards) + ' awards') AS roles
ORDER BY department
