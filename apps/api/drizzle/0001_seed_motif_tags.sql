-- The fixed list of motif tags (see packages/core/src/motifs.ts).
INSERT INTO "tags" ("name", "category") VALUES
  ('hanging_piece', 'motif'),
  ('fork', 'motif'),
  ('missed_mate', 'motif'),
  ('back_rank', 'motif')
ON CONFLICT ("name") DO NOTHING;
