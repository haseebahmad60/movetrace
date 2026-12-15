CREATE TABLE "chess_accounts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"platform" text NOT NULL,
	"username" text NOT NULL,
	"last_synced_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "games" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"account_id" uuid NOT NULL,
	"platform_game_id" text NOT NULL,
	"url" text NOT NULL,
	"played_at" timestamp with time zone NOT NULL,
	"time_control" text NOT NULL,
	"time_class" text NOT NULL,
	"color" text NOT NULL,
	"result" text NOT NULL,
	"opponent" text NOT NULL,
	"opening_eco" text,
	"analyzed_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "mistake_tags" (
	"mistake_id" uuid NOT NULL,
	"tag_id" integer NOT NULL,
	CONSTRAINT "mistake_tags_mistake_id_tag_id_pk" PRIMARY KEY("mistake_id","tag_id")
);
--> statement-breakpoint
CREATE TABLE "mistakes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"game_id" uuid NOT NULL,
	"ply" integer NOT NULL,
	"fen_before" text NOT NULL,
	"played_move" text NOT NULL,
	"played_san" text NOT NULL,
	"best_move" text NOT NULL,
	"win_pct_before" real NOT NULL,
	"win_pct_after" real NOT NULL,
	"kind" text NOT NULL,
	"phase" text NOT NULL,
	"clock_seconds" real,
	"position_key" text NOT NULL,
	"structure_key" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "puzzle_attempts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"mistake_id" uuid NOT NULL,
	"solved" boolean NOT NULL,
	"seconds_taken" integer NOT NULL,
	"attempted_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "puzzle_reviews" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"mistake_id" uuid NOT NULL,
	"due_at" timestamp with time zone NOT NULL,
	"interval_days" integer NOT NULL,
	"ease" real NOT NULL,
	"success_streak" integer NOT NULL,
	"retired" boolean DEFAULT false NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sessions" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "tags" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"category" text NOT NULL,
	CONSTRAINT "tags_name_unique" UNIQUE("name")
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"email" text NOT NULL,
	"password_hash" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "users_email_unique" UNIQUE("email")
);
--> statement-breakpoint
ALTER TABLE "chess_accounts" ADD CONSTRAINT "chess_accounts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "games" ADD CONSTRAINT "games_account_id_chess_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."chess_accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mistake_tags" ADD CONSTRAINT "mistake_tags_mistake_id_mistakes_id_fk" FOREIGN KEY ("mistake_id") REFERENCES "public"."mistakes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mistake_tags" ADD CONSTRAINT "mistake_tags_tag_id_tags_id_fk" FOREIGN KEY ("tag_id") REFERENCES "public"."tags"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mistakes" ADD CONSTRAINT "mistakes_game_id_games_id_fk" FOREIGN KEY ("game_id") REFERENCES "public"."games"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "puzzle_attempts" ADD CONSTRAINT "puzzle_attempts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "puzzle_attempts" ADD CONSTRAINT "puzzle_attempts_mistake_id_mistakes_id_fk" FOREIGN KEY ("mistake_id") REFERENCES "public"."mistakes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "puzzle_reviews" ADD CONSTRAINT "puzzle_reviews_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "puzzle_reviews" ADD CONSTRAINT "puzzle_reviews_mistake_id_mistakes_id_fk" FOREIGN KEY ("mistake_id") REFERENCES "public"."mistakes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "chess_accounts_user_platform_username" ON "chess_accounts" USING btree ("user_id","platform","username");--> statement-breakpoint
CREATE UNIQUE INDEX "games_account_platform_game" ON "games" USING btree ("account_id","platform_game_id");--> statement-breakpoint
CREATE UNIQUE INDEX "mistakes_game_ply" ON "mistakes" USING btree ("game_id","ply");--> statement-breakpoint
CREATE INDEX "mistakes_position_key_idx" ON "mistakes" USING btree ("position_key");--> statement-breakpoint
CREATE INDEX "mistakes_structure_key_idx" ON "mistakes" USING btree ("structure_key");--> statement-breakpoint
CREATE INDEX "puzzle_attempts_user_time_idx" ON "puzzle_attempts" USING btree ("user_id","attempted_at");--> statement-breakpoint
CREATE UNIQUE INDEX "puzzle_attempts_dedupe" ON "puzzle_attempts" USING btree ("user_id","mistake_id","attempted_at");--> statement-breakpoint
CREATE UNIQUE INDEX "puzzle_reviews_user_mistake" ON "puzzle_reviews" USING btree ("user_id","mistake_id");--> statement-breakpoint
CREATE INDEX "puzzle_reviews_user_due_idx" ON "puzzle_reviews" USING btree ("user_id","due_at");--> statement-breakpoint
CREATE INDEX "sessions_user_id_idx" ON "sessions" USING btree ("user_id");