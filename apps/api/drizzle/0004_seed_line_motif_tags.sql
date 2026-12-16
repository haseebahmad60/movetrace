-- Line tactics found from the engine's main line (decision D-040, packages/core/src/tactics.ts).
-- Only adds rows, so older clients and existing data are unaffected.
INSERT INTO "tags" ("name", "category") VALUES
  ('pin', 'motif'),
  ('skewer', 'motif'),
  ('discovered_attack', 'motif'),
  ('removing_the_defender', 'motif'),
  ('deflection', 'motif')
ON CONFLICT ("name") DO NOTHING;
