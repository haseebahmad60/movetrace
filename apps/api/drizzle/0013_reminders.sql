CREATE TABLE "reminders" (
	"session_id" text PRIMARY KEY NOT NULL,
	"endpoint" text NOT NULL,
	"p256dh" text NOT NULL,
	"auth" text NOT NULL,
	"hour" integer NOT NULL,
	"time_zone" text NOT NULL,
	"account" text,
	"sent_at" timestamp with time zone,
	"unanswered" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "reminders_endpoint_unique" UNIQUE("endpoint")
);
--> statement-breakpoint
ALTER TABLE "mistakes" ADD COLUMN "good_moves" integer;--> statement-breakpoint
ALTER TABLE "reminders" ADD CONSTRAINT "reminders_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE cascade ON UPDATE no action;