ALTER TABLE "chess_accounts" ADD COLUMN "removed_at" timestamp with time zone;--> statement-breakpoint
CREATE INDEX "puzzle_attempts_mistake_idx" ON "puzzle_attempts" USING btree ("mistake_id");--> statement-breakpoint
CREATE INDEX "puzzle_reviews_mistake_idx" ON "puzzle_reviews" USING btree ("mistake_id");