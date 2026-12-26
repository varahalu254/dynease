ALTER TABLE "ads_visibility" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "ads" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "audit_log" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "service_requests" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "assignment_events" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "password_setup" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "users" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "restaurants" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "plans" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "tables" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "tables_assignment" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "menu_categories" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "menu_categories_items" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "order_details" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "customer_orders" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "order_items" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "leads" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "shifts" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "rosters" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "plan_requests" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "restaurant_info" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "table_session" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
-- Supabase provides this backend role. Plain PostgreSQL can use the table owner.
DO $$
DECLARE
  application_table text;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    FOREACH application_table IN ARRAY ARRAY[
      'ads_visibility','ads','audit_log','service_requests','assignment_events','password_setup',
      'users','restaurants','plans','tables','tables_assignment','menu_categories','menu_categories_items',
      'order_details','customer_orders','order_items','leads','shifts','rosters','plan_requests',
      'restaurant_info','table_session'
    ] LOOP
      EXECUTE format('CREATE POLICY dynease_backend_access ON public.%I TO service_role USING (true) WITH CHECK (true)', application_table);
    END LOOP;
  END IF;
END $$;
