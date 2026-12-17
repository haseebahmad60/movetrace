ALTER TABLE "puzzle_attempts" ADD COLUMN "kind" text;--> statement-breakpoint
ALTER TABLE "puzzle_attempts" ADD COLUMN "puzzle_length" integer;--> statement-breakpoint
ALTER TABLE "puzzle_attempts" ADD COLUMN "used_help" boolean;--> statement-breakpoint
ALTER TABLE "puzzle_attempts" ADD COLUMN "puzzle_rating" integer;