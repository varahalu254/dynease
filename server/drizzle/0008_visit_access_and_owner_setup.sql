CREATE TABLE "password_setup" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"token_hash" varchar(64) NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"session_version" integer NOT NULL,
	CONSTRAINT "password_setup_token_hash_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
ALTER TABLE "restaurants" ADD COLUMN "billing_cycle" varchar(10);--> statement-breakpoint
ALTER TABLE "tables" ADD COLUMN "capacity" integer DEFAULT 4 NOT NULL;--> statement-breakpoint
ALTER TABLE "tables" ADD COLUMN "section" varchar(100) DEFAULT 'Main Area' NOT NULL;--> statement-breakpoint
ALTER TABLE "tables" ADD COLUMN "assignment_mode" varchar(30) DEFAULT 'HYBRID' NOT NULL;--> statement-breakpoint
ALTER TABLE "password_setup" ADD CONSTRAINT "password_setup_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;