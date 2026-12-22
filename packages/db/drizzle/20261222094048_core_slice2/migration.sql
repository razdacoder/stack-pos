CREATE TABLE "module_settings" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
	"row_version" xid8 DEFAULT pg_current_xact_id() NOT NULL,
	"module" text NOT NULL,
	"branch_id" uuid,
	"enabled" boolean NOT NULL,
	"settings" jsonb DEFAULT '{}' NOT NULL,
	CONSTRAINT "module_settings_module_branch_id_key" UNIQUE NULLS NOT DISTINCT("module","branch_id"),
	CONSTRAINT "module_settings_id_v7_check" CHECK (uuid_extract_version("id") IS NOT DISTINCT FROM 7)
);
--> statement-breakpoint
CREATE TABLE "branch_variants" (
	"branch_id" uuid,
	"variant_id" uuid,
	"price_override" bigint,
	"available" boolean DEFAULT true NOT NULL,
	"removed_at" timestamp(3) with time zone,
	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
	"row_version" xid8 DEFAULT pg_current_xact_id() NOT NULL,
	CONSTRAINT "branch_variants_pkey" PRIMARY KEY("branch_id","variant_id"),
	CONSTRAINT "branch_variants_price_override_non_negative" CHECK ("price_override" >= 0)
);
--> statement-breakpoint
CREATE TABLE "discounts" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
	"row_version" xid8 DEFAULT pg_current_xact_id() NOT NULL,
	"name" text NOT NULL,
	"kind" text NOT NULL,
	"value" bigint NOT NULL,
	"scope" text NOT NULL,
	"requires_approval" boolean DEFAULT false NOT NULL,
	"archived_at" timestamp(3) with time zone,
	CONSTRAINT "discounts_id_v7_check" CHECK (uuid_extract_version("id") IS NOT DISTINCT FROM 7),
	CONSTRAINT "discounts_value_check" CHECK ("value" > 0),
	CONSTRAINT "discounts_percent_value_check" CHECK ("kind" <> 'percent' OR "value" <= 10000)
);
--> statement-breakpoint
CREATE TABLE "modifier_groups" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
	"row_version" xid8 DEFAULT pg_current_xact_id() NOT NULL,
	"name" text NOT NULL,
	"min_select" integer DEFAULT 0 NOT NULL,
	"max_select" integer,
	"archived_at" timestamp(3) with time zone,
	CONSTRAINT "modifier_groups_id_v7_check" CHECK (uuid_extract_version("id") IS NOT DISTINCT FROM 7),
	CONSTRAINT "modifier_groups_min_select_check" CHECK ("min_select" >= 0),
	CONSTRAINT "modifier_groups_max_select_check" CHECK ("max_select" IS NULL OR "max_select" >= "min_select")
);
--> statement-breakpoint
CREATE TABLE "modifiers" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
	"row_version" xid8 DEFAULT pg_current_xact_id() NOT NULL,
	"group_id" uuid NOT NULL,
	"name" text NOT NULL,
	"price" bigint DEFAULT 0 NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"archived_at" timestamp(3) with time zone,
	CONSTRAINT "modifiers_id_v7_check" CHECK (uuid_extract_version("id") IS NOT DISTINCT FROM 7),
	CONSTRAINT "modifiers_price_non_negative" CHECK ("price" >= 0)
);
--> statement-breakpoint
CREATE TABLE "product_modifier_groups" (
	"product_id" uuid,
	"group_id" uuid,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"removed_at" timestamp(3) with time zone,
	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
	"row_version" xid8 DEFAULT pg_current_xact_id() NOT NULL,
	CONSTRAINT "product_modifier_groups_pkey" PRIMARY KEY("product_id","group_id")
);
--> statement-breakpoint
CREATE TABLE "customers" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
	"row_version" xid8 DEFAULT pg_current_xact_id() NOT NULL,
	"name" text,
	"phone_e164" text,
	"email" text,
	"note" text,
	"notify_opt_in" boolean DEFAULT false NOT NULL,
	"credit_balance" bigint DEFAULT 0 NOT NULL,
	"merged_into_id" uuid,
	"erased_at" timestamp(3) with time zone,
	CONSTRAINT "customers_id_v7_check" CHECK (uuid_extract_version("id") IS NOT DISTINCT FROM 7)
);
--> statement-breakpoint
CREATE TABLE "store_credit_entries" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
	"customer_id" uuid NOT NULL,
	"amount" bigint NOT NULL,
	"reason" text NOT NULL,
	"order_id" uuid,
	"payment_id" uuid,
	"till_id" uuid,
	"user_id" uuid,
	"occurred_at" timestamp(3) with time zone NOT NULL,
	CONSTRAINT "store_credit_entries_id_v7_check" CHECK (uuid_extract_version("id") IS NOT DISTINCT FROM 7),
	CONSTRAINT "store_credit_entries_amount_non_zero" CHECK ("amount" <> 0)
);
--> statement-breakpoint
CREATE TABLE "order_discounts" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
	"row_version" xid8 DEFAULT pg_current_xact_id() NOT NULL,
	"order_id" uuid NOT NULL,
	"order_item_id" uuid,
	"discount_id" uuid,
	"name" text NOT NULL,
	"kind" text NOT NULL,
	"value" bigint NOT NULL,
	"amount" bigint NOT NULL,
	"approved_by_user_id" uuid,
	CONSTRAINT "order_discounts_id_v7_check" CHECK (uuid_extract_version("id") IS NOT DISTINCT FROM 7)
);
--> statement-breakpoint
CREATE TABLE "order_item_modifiers" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
	"row_version" xid8 DEFAULT pg_current_xact_id() NOT NULL,
	"order_item_id" uuid NOT NULL,
	"modifier_id" uuid NOT NULL,
	"group_name" text NOT NULL,
	"name" text NOT NULL,
	"unit_price" bigint NOT NULL,
	"quantity_milli" bigint DEFAULT 1000 NOT NULL,
	"amount" bigint NOT NULL,
	CONSTRAINT "order_item_modifiers_id_v7_check" CHECK (uuid_extract_version("id") IS NOT DISTINCT FROM 7),
	CONSTRAINT "order_item_modifiers_unit_price_non_negative" CHECK ("unit_price" >= 0)
);
--> statement-breakpoint
CREATE TABLE "cash_movements" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
	"shift_id" uuid NOT NULL,
	"amount" bigint NOT NULL,
	"reason" text NOT NULL,
	"user_id" uuid NOT NULL,
	"occurred_at" timestamp(3) with time zone NOT NULL,
	CONSTRAINT "cash_movements_id_v7_check" CHECK (uuid_extract_version("id") IS NOT DISTINCT FROM 7),
	CONSTRAINT "cash_movements_amount_non_zero" CHECK ("amount" <> 0)
);
--> statement-breakpoint
CREATE TABLE "shifts" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
	"till_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"opening_float" bigint NOT NULL,
	"opened_at" timestamp(3) with time zone NOT NULL,
	"closed_at" timestamp(3) with time zone,
	"closed_by_user_id" uuid,
	"counted_cash" bigint,
	"expected_cash" bigint,
	CONSTRAINT "shifts_id_v7_check" CHECK (uuid_extract_version("id") IS NOT DISTINCT FROM 7),
	CONSTRAINT "shifts_opening_float_non_negative" CHECK ("opening_float" >= 0),
	CONSTRAINT "shifts_counted_cash_non_negative" CHECK ("counted_cash" >= 0)
);
--> statement-breakpoint
CREATE TABLE "stock_levels" (
	"branch_id" uuid,
	"variant_id" uuid,
	"on_hand_milli" bigint DEFAULT 0 NOT NULL,
	"low_threshold_milli" bigint,
	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "stock_levels_pkey" PRIMARY KEY("branch_id","variant_id")
);
--> statement-breakpoint
CREATE TABLE "stock_movements" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
	"branch_id" uuid NOT NULL,
	"variant_id" uuid NOT NULL,
	"delta_milli" bigint NOT NULL,
	"reason" text NOT NULL,
	"unit_cost" bigint,
	"transfer_id" uuid,
	"order_item_id" uuid,
	"user_id" uuid,
	"note" text,
	"occurred_at" timestamp(3) with time zone NOT NULL,
	CONSTRAINT "stock_movements_id_v7_check" CHECK (uuid_extract_version("id") IS NOT DISTINCT FROM 7),
	CONSTRAINT "stock_movements_delta_milli_non_zero" CHECK ("delta_milli" <> 0),
	CONSTRAINT "stock_movements_unit_cost_non_negative" CHECK ("unit_cost" >= 0)
);
--> statement-breakpoint
CREATE TABLE "sync_conflicts" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
	"till_id" uuid NOT NULL,
	"event_id" uuid NOT NULL,
	"entity" text NOT NULL,
	"entity_id" uuid,
	"reason" text NOT NULL,
	"details" jsonb DEFAULT '{}' NOT NULL,
	"resolution" text,
	"resolved_by_user_id" uuid,
	"resolved_at" timestamp(3) with time zone,
	CONSTRAINT "sync_conflicts_id_v7_check" CHECK (uuid_extract_version("id") IS NOT DISTINCT FROM 7)
);
--> statement-breakpoint
CREATE TABLE "jobs" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
	"type" text NOT NULL,
	"status" text NOT NULL,
	"params" jsonb DEFAULT '{}' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"max_attempts" integer DEFAULT 5 NOT NULL,
	"run_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
	"locked_at" timestamp(3) with time zone,
	"locked_by" text,
	"last_error" text,
	"result" jsonb,
	"result_file" text,
	"created_by_user_id" uuid,
	"finished_at" timestamp(3) with time zone,
	CONSTRAINT "jobs_id_v7_check" CHECK (uuid_extract_version("id") IS NOT DISTINCT FROM 7)
);
--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "shift_id" uuid;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "customer_id" uuid;--> statement-breakpoint
ALTER TABLE "payments" ADD COLUMN "shift_id" uuid;--> statement-breakpoint
CREATE INDEX "module_settings_row_version_idx" ON "module_settings" ("row_version");--> statement-breakpoint
CREATE INDEX "module_settings_branch_id_idx" ON "module_settings" ("branch_id");--> statement-breakpoint
CREATE INDEX "branch_variants_variant_id_idx" ON "branch_variants" ("variant_id");--> statement-breakpoint
CREATE INDEX "branch_variants_row_version_idx" ON "branch_variants" ("row_version");--> statement-breakpoint
CREATE INDEX "discounts_row_version_idx" ON "discounts" ("row_version");--> statement-breakpoint
CREATE INDEX "modifier_groups_row_version_idx" ON "modifier_groups" ("row_version");--> statement-breakpoint
CREATE INDEX "modifiers_row_version_idx" ON "modifiers" ("row_version");--> statement-breakpoint
CREATE INDEX "modifiers_group_id_idx" ON "modifiers" ("group_id");--> statement-breakpoint
CREATE INDEX "product_modifier_groups_group_id_idx" ON "product_modifier_groups" ("group_id");--> statement-breakpoint
CREATE INDEX "product_modifier_groups_row_version_idx" ON "product_modifier_groups" ("row_version");--> statement-breakpoint
CREATE INDEX "customers_row_version_idx" ON "customers" ("row_version");--> statement-breakpoint
CREATE INDEX "customers_phone_e164_idx" ON "customers" ("phone_e164");--> statement-breakpoint
CREATE INDEX "customers_email_idx" ON "customers" (lower("email"));--> statement-breakpoint
CREATE INDEX "customers_merged_into_id_idx" ON "customers" ("merged_into_id");--> statement-breakpoint
CREATE UNIQUE INDEX "store_credit_entries_payment_id_reason_key" ON "store_credit_entries" ("payment_id","reason") WHERE "payment_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "store_credit_entries_customer_id_idx" ON "store_credit_entries" ("customer_id");--> statement-breakpoint
CREATE INDEX "store_credit_entries_order_id_idx" ON "store_credit_entries" ("order_id");--> statement-breakpoint
CREATE INDEX "store_credit_entries_till_id_idx" ON "store_credit_entries" ("till_id");--> statement-breakpoint
CREATE INDEX "store_credit_entries_user_id_idx" ON "store_credit_entries" ("user_id");--> statement-breakpoint
CREATE INDEX "order_discounts_row_version_idx" ON "order_discounts" ("row_version");--> statement-breakpoint
CREATE INDEX "order_discounts_order_id_idx" ON "order_discounts" ("order_id");--> statement-breakpoint
CREATE INDEX "order_discounts_order_item_id_idx" ON "order_discounts" ("order_item_id");--> statement-breakpoint
CREATE INDEX "order_discounts_discount_id_idx" ON "order_discounts" ("discount_id");--> statement-breakpoint
CREATE INDEX "order_discounts_approved_by_user_id_idx" ON "order_discounts" ("approved_by_user_id");--> statement-breakpoint
CREATE INDEX "order_item_modifiers_row_version_idx" ON "order_item_modifiers" ("row_version");--> statement-breakpoint
CREATE INDEX "order_item_modifiers_order_item_id_idx" ON "order_item_modifiers" ("order_item_id");--> statement-breakpoint
CREATE INDEX "order_item_modifiers_modifier_id_idx" ON "order_item_modifiers" ("modifier_id");--> statement-breakpoint
CREATE INDEX "orders_shift_id_idx" ON "orders" ("shift_id");--> statement-breakpoint
CREATE INDEX "orders_customer_id_idx" ON "orders" ("customer_id");--> statement-breakpoint
CREATE INDEX "payments_shift_id_idx" ON "payments" ("shift_id");--> statement-breakpoint
CREATE INDEX "cash_movements_shift_id_idx" ON "cash_movements" ("shift_id");--> statement-breakpoint
CREATE INDEX "cash_movements_user_id_idx" ON "cash_movements" ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "shifts_open_till_key" ON "shifts" ("till_id") WHERE "closed_at" IS NULL;--> statement-breakpoint
CREATE INDEX "shifts_till_id_idx" ON "shifts" ("till_id");--> statement-breakpoint
CREATE INDEX "shifts_branch_id_idx" ON "shifts" ("branch_id");--> statement-breakpoint
CREATE INDEX "shifts_user_id_idx" ON "shifts" ("user_id");--> statement-breakpoint
CREATE INDEX "shifts_closed_by_user_id_idx" ON "shifts" ("closed_by_user_id");--> statement-breakpoint
CREATE INDEX "stock_levels_variant_id_idx" ON "stock_levels" ("variant_id");--> statement-breakpoint
CREATE UNIQUE INDEX "stock_movements_order_item_key" ON "stock_movements" ("order_item_id","variant_id","reason") WHERE "order_item_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "stock_movements_branch_id_variant_id_occurred_at_idx" ON "stock_movements" ("branch_id","variant_id","occurred_at");--> statement-breakpoint
CREATE INDEX "stock_movements_variant_id_idx" ON "stock_movements" ("variant_id");--> statement-breakpoint
CREATE INDEX "stock_movements_user_id_idx" ON "stock_movements" ("user_id");--> statement-breakpoint
CREATE INDEX "sync_conflicts_resolved_at_idx" ON "sync_conflicts" ("resolved_at");--> statement-breakpoint
CREATE INDEX "sync_conflicts_till_id_idx" ON "sync_conflicts" ("till_id");--> statement-breakpoint
CREATE INDEX "sync_conflicts_resolved_by_user_id_idx" ON "sync_conflicts" ("resolved_by_user_id");--> statement-breakpoint
CREATE INDEX "jobs_status_run_at_idx" ON "jobs" ("status","run_at");--> statement-breakpoint
CREATE INDEX "jobs_created_by_user_id_idx" ON "jobs" ("created_by_user_id");--> statement-breakpoint
ALTER TABLE "module_settings" ADD CONSTRAINT "module_settings_branch_id_branches_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id");--> statement-breakpoint
ALTER TABLE "branch_variants" ADD CONSTRAINT "branch_variants_branch_id_branches_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id");--> statement-breakpoint
ALTER TABLE "branch_variants" ADD CONSTRAINT "branch_variants_variant_id_variants_id_fkey" FOREIGN KEY ("variant_id") REFERENCES "variants"("id");--> statement-breakpoint
ALTER TABLE "modifiers" ADD CONSTRAINT "modifiers_group_id_modifier_groups_id_fkey" FOREIGN KEY ("group_id") REFERENCES "modifier_groups"("id");--> statement-breakpoint
ALTER TABLE "product_modifier_groups" ADD CONSTRAINT "product_modifier_groups_product_id_products_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id");--> statement-breakpoint
ALTER TABLE "product_modifier_groups" ADD CONSTRAINT "product_modifier_groups_group_id_modifier_groups_id_fkey" FOREIGN KEY ("group_id") REFERENCES "modifier_groups"("id");--> statement-breakpoint
ALTER TABLE "customers" ADD CONSTRAINT "customers_merged_into_id_customers_id_fkey" FOREIGN KEY ("merged_into_id") REFERENCES "customers"("id");--> statement-breakpoint
ALTER TABLE "store_credit_entries" ADD CONSTRAINT "store_credit_entries_customer_id_customers_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id");--> statement-breakpoint
ALTER TABLE "store_credit_entries" ADD CONSTRAINT "store_credit_entries_order_id_orders_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id");--> statement-breakpoint
ALTER TABLE "store_credit_entries" ADD CONSTRAINT "store_credit_entries_payment_id_payments_id_fkey" FOREIGN KEY ("payment_id") REFERENCES "payments"("id");--> statement-breakpoint
ALTER TABLE "store_credit_entries" ADD CONSTRAINT "store_credit_entries_till_id_tills_id_fkey" FOREIGN KEY ("till_id") REFERENCES "tills"("id");--> statement-breakpoint
ALTER TABLE "store_credit_entries" ADD CONSTRAINT "store_credit_entries_user_id_users_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id");--> statement-breakpoint
ALTER TABLE "order_discounts" ADD CONSTRAINT "order_discounts_order_id_orders_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id");--> statement-breakpoint
ALTER TABLE "order_discounts" ADD CONSTRAINT "order_discounts_order_item_id_order_items_id_fkey" FOREIGN KEY ("order_item_id") REFERENCES "order_items"("id");--> statement-breakpoint
ALTER TABLE "order_discounts" ADD CONSTRAINT "order_discounts_discount_id_discounts_id_fkey" FOREIGN KEY ("discount_id") REFERENCES "discounts"("id");--> statement-breakpoint
ALTER TABLE "order_discounts" ADD CONSTRAINT "order_discounts_approved_by_user_id_users_id_fkey" FOREIGN KEY ("approved_by_user_id") REFERENCES "users"("id");--> statement-breakpoint
ALTER TABLE "order_item_modifiers" ADD CONSTRAINT "order_item_modifiers_order_item_id_order_items_id_fkey" FOREIGN KEY ("order_item_id") REFERENCES "order_items"("id");--> statement-breakpoint
ALTER TABLE "order_item_modifiers" ADD CONSTRAINT "order_item_modifiers_modifier_id_modifiers_id_fkey" FOREIGN KEY ("modifier_id") REFERENCES "modifiers"("id");--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_shift_id_shifts_id_fkey" FOREIGN KEY ("shift_id") REFERENCES "shifts"("id");--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_customer_id_customers_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id");--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_shift_id_shifts_id_fkey" FOREIGN KEY ("shift_id") REFERENCES "shifts"("id");--> statement-breakpoint
ALTER TABLE "cash_movements" ADD CONSTRAINT "cash_movements_shift_id_shifts_id_fkey" FOREIGN KEY ("shift_id") REFERENCES "shifts"("id");--> statement-breakpoint
ALTER TABLE "cash_movements" ADD CONSTRAINT "cash_movements_user_id_users_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id");--> statement-breakpoint
ALTER TABLE "shifts" ADD CONSTRAINT "shifts_till_id_tills_id_fkey" FOREIGN KEY ("till_id") REFERENCES "tills"("id");--> statement-breakpoint
ALTER TABLE "shifts" ADD CONSTRAINT "shifts_branch_id_branches_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id");--> statement-breakpoint
ALTER TABLE "shifts" ADD CONSTRAINT "shifts_user_id_users_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id");--> statement-breakpoint
ALTER TABLE "shifts" ADD CONSTRAINT "shifts_closed_by_user_id_users_id_fkey" FOREIGN KEY ("closed_by_user_id") REFERENCES "users"("id");--> statement-breakpoint
ALTER TABLE "stock_levels" ADD CONSTRAINT "stock_levels_branch_id_branches_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id");--> statement-breakpoint
ALTER TABLE "stock_levels" ADD CONSTRAINT "stock_levels_variant_id_variants_id_fkey" FOREIGN KEY ("variant_id") REFERENCES "variants"("id");--> statement-breakpoint
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_branch_id_branches_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id");--> statement-breakpoint
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_variant_id_variants_id_fkey" FOREIGN KEY ("variant_id") REFERENCES "variants"("id");--> statement-breakpoint
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_order_item_id_order_items_id_fkey" FOREIGN KEY ("order_item_id") REFERENCES "order_items"("id");--> statement-breakpoint
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_user_id_users_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id");--> statement-breakpoint
ALTER TABLE "sync_conflicts" ADD CONSTRAINT "sync_conflicts_till_id_tills_id_fkey" FOREIGN KEY ("till_id") REFERENCES "tills"("id");--> statement-breakpoint
ALTER TABLE "sync_conflicts" ADD CONSTRAINT "sync_conflicts_resolved_by_user_id_users_id_fkey" FOREIGN KEY ("resolved_by_user_id") REFERENCES "users"("id");--> statement-breakpoint
ALTER TABLE "jobs" ADD CONSTRAINT "jobs_created_by_user_id_users_id_fkey" FOREIGN KEY ("created_by_user_id") REFERENCES "users"("id");