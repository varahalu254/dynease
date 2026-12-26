CREATE TABLE "login_handoffs" (
	"digest" varchar(64) PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"session_version" integer NOT NULL,
	"destination" varchar(255) NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "login_handoffs" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "job_runs" (
	"name" varchar(64) PRIMARY KEY NOT NULL,
	"slot" timestamp with time zone NOT NULL,
	"succeeded_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "job_runs" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
DROP INDEX "tables_restaurant_code_unique";--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "kitchen_staff" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "login_handoffs" ADD CONSTRAINT "login_handoffs_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "restaurants_active_domain_unique" ON "restaurants" USING btree (lower("domain")) WHERE "restaurants"."is_deleted" = false;--> statement-breakpoint
CREATE UNIQUE INDEX "tables_restaurant_code_unique" ON "tables" USING btree ("restaurant_id","table_code") WHERE "tables"."is_deleted" = false;
--> statement-breakpoint
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    CREATE POLICY dynease_backend_access ON login_handoffs TO service_role USING (true) WITH CHECK (true);
    CREATE POLICY dynease_backend_access ON job_runs TO service_role USING (true) WITH CHECK (true);
  END IF;
END $$;
