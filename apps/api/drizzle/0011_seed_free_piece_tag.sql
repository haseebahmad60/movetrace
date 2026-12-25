-- "Missed free piece" (decision D-502, packages/core/src/motifs.ts).
-- Only adds a row, so older clients and existing data are unaffected.
INSERT INTO "tags" ("name", "category") VALUES
  ('free_piece', 'motif')
ON CONFLICT ("name") DO NOTHING;
