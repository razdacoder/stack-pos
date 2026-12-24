ALTER TABLE "order_status_events" ADD COLUMN "reason_code" text;--> statement-breakpoint
ALTER TABLE "order_status_events" ADD COLUMN "approved_by_user_id" uuid;--> statement-breakpoint
ALTER TABLE "order_status_events" ADD COLUMN "overrides" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
CREATE INDEX "order_status_events_approved_by_user_id_idx" ON "order_status_events" ("approved_by_user_id");--> statement-breakpoint
ALTER TABLE "order_status_events" ADD CONSTRAINT "order_status_events_approved_by_user_id_users_id_fkey" FOREIGN KEY ("approved_by_user_id") REFERENCES "users"("id");--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_closed_once_check" CHECK ("completed_at" IS NULL OR "voided_at" IS NULL);