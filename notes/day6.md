# Day 6 (Dec 2, 2026): the teaming network

- Added derived links at import (`teaming/import.py` DERIVE): `TEAMED_WITH` (813, one per prime -> sub pair, with
  subaward count, award count and dollars) and `Family` + `IN_FAMILY` (47 corporate families, 185 firms, grouped by
  `parent_uei` where 2+ firms are in the graph). All existing node and relationship counts unchanged; verify() passes,
  including the new checks (every prime -> sub pair has exactly one TEAMED_WITH, no TEAMED_WITH without a chain).
- Store: 11,476 nodes, 36,930 relationships, 16.5 MB (was 11,429 / 35,932 / 16.3 MB).
- New `teaming ask` shapes (24 in all): warm_intros, intro_path (shortestPath), rivals, corporate_family.
  New templates T14-T17. tests/test_network.py keeps import, browser and template Cypher equal.
- Browser: the page derives the same links after loading the slice (5,632 nodes, 10,953 relationships) and shows a
  "Teaming network" card (warm intros, rivals, prime's family) for the selected answer; each answer links to its
  contract on USAspending.gov.
- Eval re-run on the rebuilt store: identical scores (graph 20/20 vs flat 4/20; reworded 18/20 vs 3/20). Median graph
  time 55 ms vs 56 ms in the committed run (timing noise), so the committed `eval/results.md` was kept.
