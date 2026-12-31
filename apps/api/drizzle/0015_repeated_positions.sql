CREATE TABLE "repeated_positions" (
	"user_id" uuid NOT NULL,
	"revision" integer NOT NULL,
	"depth" integer NOT NULL,
	"count" integer NOT NULL,
	"data" "bytea" NOT NULL,
	CONSTRAINT "repeated_positions_user_id_revision_pk" PRIMARY KEY("user_id","revision")
);
--> statement-breakpoint
ALTER TABLE "repeated_positions" ADD CONSTRAINT "repeated_positions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;