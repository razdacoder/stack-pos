CREATE TABLE "till_pairing_codes" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
	"till_id" uuid NOT NULL,
	"code_hash" text NOT NULL,
	"expires_at" timestamp(3) with time zone NOT NULL,
	"used_at" timestamp(3) with time zone,
	"cancelled_at" timestamp(3) with time zone,
	"created_by_user_id" uuid,
	CONSTRAINT "till_pairing_codes_id_v7_check" CHECK (uuid_extract_version("id") IS NOT DISTINCT FROM 7)
);
--> statement-breakpoint
CREATE TABLE "sync_parked_events" (
	"event_id" uuid PRIMARY KEY,
	"till_id" uuid NOT NULL,
	"entity" text NOT NULL,
	"entity_id" uuid NOT NULL,
	"seq" bigint NOT NULL,
	"event_type" text NOT NULL,
	"payload" jsonb NOT NULL,
	"error_code" text NOT NULL,
	"error_message" text NOT NULL,
	"attempts" integer DEFAULT 1 NOT NULL,
	"last_attempt_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
	"waits_for_id" uuid,
	"resolved_at" timestamp(3) with time zone,
	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sync_parked_events_event_id_v7_check" CHECK (uuid_extract_version("event_id") IS NOT DISTINCT FROM 7)
);
--> statement-breakpoint
ALTER TABLE "tills" ADD COLUMN "os" text;--> statement-breakpoint
ALTER TABLE "tills" ADD COLUMN "app_version" text;--> statement-breakpoint
ALTER TABLE "tills" ADD COLUMN "protocol_version" integer;--> statement-breakpoint
ALTER TABLE "tills" ADD COLUMN "unsent_count" integer;--> statement-breakpoint
ALTER TABLE "tills" ADD COLUMN "oldest_unsent_at" timestamp(3) with time zone;--> statement-breakpoint
ALTER TABLE "tills" ADD COLUMN "last_push_at" timestamp(3) with time zone;--> statement-breakpoint
ALTER TABLE "tills" ADD COLUMN "last_pull_at" timestamp(3) with time zone;--> statement-breakpoint
ALTER TABLE "tills" ADD COLUMN "clock_drift_ms" bigint;--> statement-breakpoint
ALTER TABLE "tills" ADD COLUMN "recovery_until" timestamp(3) with time zone;--> statement-breakpoint
ALTER TABLE "tills" ADD COLUMN "replaced_by_till_id" uuid;--> statement-breakpoint
ALTER TABLE "order_discounts" ADD COLUMN "removed_at" timestamp(3) with time zone;--> statement-breakpoint
ALTER TABLE "order_item_modifiers" ADD COLUMN "removed_at" timestamp(3) with time zone;--> statement-breakpoint
ALTER TABLE "order_item_taxes" ADD COLUMN "removed_at" timestamp(3) with time zone;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "held_by_till_id" uuid;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "revision" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "pricing_unverified" text;--> statement-breakpoint
ALTER TABLE "sync_receipts" ADD COLUMN "entity_id" uuid;--> statement-breakpoint
CREATE UNIQUE INDEX "till_pairing_codes_code_hash_live_key" ON "till_pairing_codes" ("code_hash") WHERE "used_at" IS NULL AND "cancelled_at" IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "till_pairing_codes_till_id_live_key" ON "till_pairing_codes" ("till_id") WHERE "used_at" IS NULL AND "cancelled_at" IS NULL;--> statement-breakpoint
CREATE INDEX "till_pairing_codes_till_id_idx" ON "till_pairing_codes" ("till_id");--> statement-breakpoint
CREATE INDEX "till_pairing_codes_created_by_user_id_idx" ON "till_pairing_codes" ("created_by_user_id");--> statement-breakpoint
CREATE INDEX "tills_replaced_by_till_id_idx" ON "tills" ("replaced_by_till_id");--> statement-breakpoint
CREATE INDEX "orders_held_by_till_id_idx" ON "orders" ("held_by_till_id");--> statement-breakpoint
CREATE INDEX "orders_pricing_unverified_idx" ON "orders" ("pricing_unverified") WHERE "pricing_unverified" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "sync_parked_events_till_id_idx" ON "sync_parked_events" ("till_id");--> statement-breakpoint
CREATE INDEX "sync_parked_events_waits_for_id_idx" ON "sync_parked_events" ("waits_for_id");--> statement-breakpoint
CREATE INDEX "sync_parked_events_unresolved_idx" ON "sync_parked_events" ("entity_id","till_id","seq") WHERE "resolved_at" IS NULL;--> statement-breakpoint
CREATE INDEX "sync_receipts_entity_id_idx" ON "sync_receipts" ("entity_id");--> statement-breakpoint
ALTER TABLE "till_pairing_codes" ADD CONSTRAINT "till_pairing_codes_till_id_tills_id_fkey" FOREIGN KEY ("till_id") REFERENCES "tills"("id");--> statement-breakpoint
ALTER TABLE "till_pairing_codes" ADD CONSTRAINT "till_pairing_codes_created_by_user_id_users_id_fkey" FOREIGN KEY ("created_by_user_id") REFERENCES "users"("id");--> statement-breakpoint
ALTER TABLE "tills" ADD CONSTRAINT "tills_replaced_by_till_id_tills_id_fkey" FOREIGN KEY ("replaced_by_till_id") REFERENCES "tills"("id");--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_held_by_till_id_tills_id_fkey" FOREIGN KEY ("held_by_till_id") REFERENCES "tills"("id");--> statement-breakpoint
ALTER TABLE "sync_parked_events" ADD CONSTRAINT "sync_parked_events_till_id_tills_id_fkey" FOREIGN KEY ("till_id") REFERENCES "tills"("id");--> statement-breakpoint
ALTER TABLE "tills" ADD CONSTRAINT "tills_unsent_count_non_negative" CHECK ("unsent_count" >= 0);--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_revision_check" CHECK ("revision" >= 1);