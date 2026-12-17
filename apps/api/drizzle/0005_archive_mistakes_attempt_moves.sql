ALTER TABLE "mistakes" ADD COLUMN "archived_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "puzzle_attempts" ADD COLUMN "moves" integer;