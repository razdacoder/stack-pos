CREATE TABLE "branches" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
	"row_version" xid8 DEFAULT pg_current_xact_id() NOT NULL,
	"name" text NOT NULL,
	"code" text NOT NULL CONSTRAINT "branches_code_key" UNIQUE,
	"address" text,
	"phone_number" text,
	"timezone" text,
	"receipt_footer" text,
	"archived_at" timestamp(3) with time zone,
	CONSTRAINT "branches_id_v7_check" CHECK (uuid_extract_version("id") IS NOT DISTINCT FROM 7)
);
--> statement-breakpoint
CREATE TABLE "business" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
	"row_version" xid8 DEFAULT pg_current_xact_id() NOT NULL,
	"singleton" boolean DEFAULT true NOT NULL CONSTRAINT "business_singleton_key" UNIQUE,
	"name" text NOT NULL,
	"primary_module" text NOT NULL,
	"currency_code" text NOT NULL,
	"currency_minor_unit_digits" smallint NOT NULL,
	"currency_locked_at" timestamp(3) with time zone,
	"timezone" text NOT NULL,
	CONSTRAINT "business_id_v7_check" CHECK (uuid_extract_version("id") IS NOT DISTINCT FROM 7),
	CONSTRAINT "business_singleton_check" CHECK ("singleton"),
	CONSTRAINT "business_currency_code_check" CHECK ("currency_code" ~ '^[A-Z]{3}$'),
	CONSTRAINT "business_currency_minor_unit_digits_check" CHECK ("currency_minor_unit_digits" BETWEEN 0 AND 4)
);
--> statement-breakpoint
CREATE TABLE "invoice_counters" (
	"branch_id" uuid,
	"series" text DEFAULT 'sale',
	"next_no" bigint DEFAULT 1 NOT NULL,
	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "invoice_counters_pkey" PRIMARY KEY("branch_id","series"),
	CONSTRAINT "invoice_counters_next_no_check" CHECK ("next_no" >= 1)
);
--> statement-breakpoint
CREATE TABLE "tills" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
	"branch_id" uuid NOT NULL,
	"code" text NOT NULL CONSTRAINT "tills_code_key" UNIQUE,
	"name" text NOT NULL,
	"token_hash" text CONSTRAINT "tills_token_hash_key" UNIQUE,
	"paired_at" timestamp(3) with time zone,
	"revoked_at" timestamp(3) with time zone,
	"last_seen_at" timestamp(3) with time zone,
	CONSTRAINT "tills_id_v7_check" CHECK (uuid_extract_version("id") IS NOT DISTINCT FROM 7)
);
--> statement-breakpoint
CREATE TABLE "roles" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
	"row_version" xid8 DEFAULT pg_current_xact_id() NOT NULL,
	"key" text NOT NULL CONSTRAINT "roles_key_key" UNIQUE,
	"name" text NOT NULL,
	"permissions" text[] DEFAULT '{}'::text[] NOT NULL,
	"is_system" boolean DEFAULT false NOT NULL,
	"archived_at" timestamp(3) with time zone,
	CONSTRAINT "roles_id_v7_check" CHECK (uuid_extract_version("id") IS NOT DISTINCT FROM 7)
);
--> statement-breakpoint
CREATE TABLE "user_branches" (
	"user_id" uuid,
	"branch_id" uuid,
	"removed_at" timestamp(3) with time zone,
	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
	"row_version" xid8 DEFAULT pg_current_xact_id() NOT NULL,
	CONSTRAINT "user_branches_pkey" PRIMARY KEY("user_id","branch_id")
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
	"row_version" xid8 DEFAULT pg_current_xact_id() NOT NULL,
	"role_id" uuid NOT NULL,
	"name" text NOT NULL,
	"email" text,
	"password_hash" text,
	"pin_hash" text,
	"archived_at" timestamp(3) with time zone,
	CONSTRAINT "users_id_v7_check" CHECK (uuid_extract_version("id") IS NOT DISTINCT FROM 7)
);
--> statement-breakpoint
CREATE TABLE "categories" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
	"row_version" xid8 DEFAULT pg_current_xact_id() NOT NULL,
	"parent_id" uuid,
	"name" text NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"archived_at" timestamp(3) with time zone,
	CONSTRAINT "categories_id_v7_check" CHECK (uuid_extract_version("id") IS NOT DISTINCT FROM 7)
);
--> statement-breakpoint
CREATE TABLE "product_tax_rates" (
	"product_id" uuid,
	"tax_rate_id" uuid,
	"removed_at" timestamp(3) with time zone,
	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
	"row_version" xid8 DEFAULT pg_current_xact_id() NOT NULL,
	CONSTRAINT "product_tax_rates_pkey" PRIMARY KEY("product_id","tax_rate_id")
);
--> statement-breakpoint
CREATE TABLE "products" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
	"row_version" xid8 DEFAULT pg_current_xact_id() NOT NULL,
	"category_id" uuid,
	"name" text NOT NULL,
	"description" text,
	"module" text,
	"track_stock" boolean DEFAULT false NOT NULL,
	"archived_at" timestamp(3) with time zone,
	CONSTRAINT "products_id_v7_check" CHECK (uuid_extract_version("id") IS NOT DISTINCT FROM 7)
);
--> statement-breakpoint
CREATE TABLE "tax_rates" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
	"row_version" xid8 DEFAULT pg_current_xact_id() NOT NULL,
	"name" text NOT NULL,
	"rate_bp" integer NOT NULL,
	"inclusive" boolean NOT NULL,
	"archived_at" timestamp(3) with time zone,
	CONSTRAINT "tax_rates_id_v7_check" CHECK (uuid_extract_version("id") IS NOT DISTINCT FROM 7),
	CONSTRAINT "tax_rates_rate_bp_check" CHECK ("rate_bp" BETWEEN 0 AND 10000)
);
--> statement-breakpoint
CREATE TABLE "variants" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
	"row_version" xid8 DEFAULT pg_current_xact_id() NOT NULL,
	"product_id" uuid NOT NULL,
	"name" text,
	"sku" text,
	"barcode" text,
	"price" bigint NOT NULL,
	"cost_price" bigint,
	"unit" text DEFAULT 'each' NOT NULL,
	"is_default" boolean NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"archived_at" timestamp(3) with time zone,
	CONSTRAINT "variants_id_v7_check" CHECK (uuid_extract_version("id") IS NOT DISTINCT FROM 7),
	CONSTRAINT "variants_price_non_negative" CHECK ("price" >= 0),
	CONSTRAINT "variants_cost_price_non_negative" CHECK ("cost_price" >= 0)
);
--> statement-breakpoint
CREATE TABLE "order_item_taxes" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
	"row_version" xid8 DEFAULT pg_current_xact_id() NOT NULL,
	"order_item_id" uuid NOT NULL,
	"tax_rate_id" uuid NOT NULL,
	"name" text NOT NULL,
	"rate_bp" integer NOT NULL,
	"inclusive" boolean NOT NULL,
	"amount" bigint NOT NULL,
	CONSTRAINT "order_item_taxes_order_item_id_tax_rate_id_key" UNIQUE("order_item_id","tax_rate_id"),
	CONSTRAINT "order_item_taxes_id_v7_check" CHECK (uuid_extract_version("id") IS NOT DISTINCT FROM 7)
);
--> statement-breakpoint
CREATE TABLE "order_items" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
	"row_version" xid8 DEFAULT pg_current_xact_id() NOT NULL,
	"order_id" uuid NOT NULL,
	"line_no" integer NOT NULL,
	"variant_id" uuid,
	"product_id" uuid,
	"category_id" uuid,
	"original_item_id" uuid,
	"product_name" text NOT NULL,
	"variant_name" text,
	"sku" text,
	"unit" text NOT NULL,
	"unit_price" bigint NOT NULL,
	"quantity_milli" bigint NOT NULL,
	"line_subtotal" bigint NOT NULL,
	"line_discount" bigint NOT NULL,
	"line_tax" bigint NOT NULL,
	"line_total" bigint NOT NULL,
	"note" text,
	"voided_at" timestamp(3) with time zone,
	"voided_by_user_id" uuid,
	CONSTRAINT "order_items_order_id_line_no_key" UNIQUE("order_id","line_no"),
	CONSTRAINT "order_items_id_v7_check" CHECK (uuid_extract_version("id") IS NOT DISTINCT FROM 7),
	CONSTRAINT "order_items_quantity_milli_non_zero" CHECK ("quantity_milli" <> 0),
	CONSTRAINT "order_items_unit_price_non_negative" CHECK ("unit_price" >= 0),
	CONSTRAINT "order_items_sign_check" CHECK (("line_subtotal" = 0 OR ("line_subtotal" > 0) = ("quantity_milli" > 0)) AND ("line_discount" = 0 OR ("line_discount" > 0) = ("quantity_milli" > 0)) AND ("line_tax" = 0 OR ("line_tax" > 0) = ("quantity_milli" > 0)) AND ("line_total" = 0 OR ("line_total" > 0) = ("quantity_milli" > 0)))
);
--> statement-breakpoint
CREATE TABLE "order_status_events" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
	"order_id" uuid NOT NULL,
	"from_status" text,
	"to_status" text NOT NULL,
	"user_id" uuid,
	"till_id" uuid,
	"reason" text,
	"occurred_at" timestamp(3) with time zone NOT NULL,
	CONSTRAINT "order_status_events_id_v7_check" CHECK (uuid_extract_version("id") IS NOT DISTINCT FROM 7)
);
--> statement-breakpoint
CREATE TABLE "orders" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
	"row_version" xid8 DEFAULT pg_current_xact_id() NOT NULL,
	"kind" text NOT NULL,
	"module" text NOT NULL,
	"status" text NOT NULL,
	"branch_id" uuid NOT NULL,
	"till_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"order_seq" bigint NOT NULL,
	"invoice_series" text,
	"invoice_no" bigint,
	"business_date" date,
	"original_order_id" uuid,
	"subtotal" bigint NOT NULL,
	"discount_total" bigint NOT NULL,
	"tax_total" bigint NOT NULL,
	"total" bigint NOT NULL,
	"paid_total" bigint DEFAULT 0 NOT NULL,
	"note" text,
	"occurred_at" timestamp(3) with time zone NOT NULL,
	"completed_at" timestamp(3) with time zone,
	"voided_at" timestamp(3) with time zone,
	"voided_by_user_id" uuid,
	CONSTRAINT "orders_till_id_order_seq_key" UNIQUE("till_id","order_seq"),
	CONSTRAINT "orders_branch_id_invoice_series_invoice_no_key" UNIQUE("branch_id","invoice_series","invoice_no"),
	CONSTRAINT "orders_id_v7_check" CHECK (uuid_extract_version("id") IS NOT DISTINCT FROM 7),
	CONSTRAINT "orders_invoice_pair_check" CHECK (("invoice_series" IS NULL) = ("invoice_no" IS NULL)),
	CONSTRAINT "orders_order_seq_check" CHECK ("order_seq" >= 1),
	CONSTRAINT "orders_return_original_check" CHECK ("kind" <> 'return' OR "original_order_id" IS NOT NULL)
);
--> statement-breakpoint
CREATE TABLE "payment_providers" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
	"row_version" xid8 DEFAULT pg_current_xact_id() NOT NULL,
	"key" text NOT NULL,
	"kind" text NOT NULL,
	"name" text NOT NULL,
	"enabled" boolean DEFAULT false NOT NULL,
	"config" jsonb DEFAULT '{}' NOT NULL,
	"secrets_enc" bytea,
	"secrets_key_id" text,
	"archived_at" timestamp(3) with time zone,
	CONSTRAINT "payment_providers_id_v7_check" CHECK (uuid_extract_version("id") IS NOT DISTINCT FROM 7)
);
--> statement-breakpoint
CREATE TABLE "payments" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
	"row_version" xid8 DEFAULT pg_current_xact_id() NOT NULL,
	"order_id" uuid NOT NULL,
	"method" text NOT NULL,
	"provider_id" uuid,
	"provider_ref" text,
	"manual_ref" text,
	"amount" bigint NOT NULL,
	"refund_of_payment_id" uuid,
	"tendered" bigint,
	"change_given" bigint,
	"status" text NOT NULL,
	"user_id" uuid,
	"approved_by_user_id" uuid,
	"till_id" uuid,
	"occurred_at" timestamp(3) with time zone NOT NULL,
	CONSTRAINT "payments_id_v7_check" CHECK (uuid_extract_version("id") IS NOT DISTINCT FROM 7),
	CONSTRAINT "payments_amount_non_zero" CHECK ("amount" <> 0),
	CONSTRAINT "payments_tendered_non_negative" CHECK ("tendered" >= 0),
	CONSTRAINT "payments_change_given_non_negative" CHECK ("change_given" >= 0)
);
--> statement-breakpoint
CREATE TABLE "sync_receipts" (
	"event_id" uuid PRIMARY KEY,
	"till_id" uuid NOT NULL,
	"event_type" text NOT NULL,
	"outcome" text NOT NULL,
	"received_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sync_receipts_event_id_v7_check" CHECK (uuid_extract_version("event_id") IS NOT DISTINCT FROM 7)
);
--> statement-breakpoint
CREATE TABLE "audit_log" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
	"actor_user_id" uuid,
	"till_id" uuid,
	"action" text NOT NULL,
	"entity" text NOT NULL,
	"entity_id" uuid,
	"changes" jsonb DEFAULT '{}' NOT NULL,
	"ip" inet,
	"request_id" text,
	"occurred_at" timestamp(3) with time zone NOT NULL,
	CONSTRAINT "audit_log_id_v7_check" CHECK (uuid_extract_version("id") IS NOT DISTINCT FROM 7)
);
--> statement-breakpoint
CREATE INDEX "branches_row_version_idx" ON "branches" ("row_version");--> statement-breakpoint
CREATE INDEX "business_row_version_idx" ON "business" ("row_version");--> statement-breakpoint
CREATE INDEX "tills_branch_id_idx" ON "tills" ("branch_id");--> statement-breakpoint
CREATE INDEX "roles_row_version_idx" ON "roles" ("row_version");--> statement-breakpoint
CREATE INDEX "user_branches_branch_id_idx" ON "user_branches" ("branch_id");--> statement-breakpoint
CREATE INDEX "user_branches_row_version_idx" ON "user_branches" ("row_version");--> statement-breakpoint
CREATE INDEX "users_row_version_idx" ON "users" ("row_version");--> statement-breakpoint
CREATE INDEX "users_role_id_idx" ON "users" ("role_id");--> statement-breakpoint
CREATE UNIQUE INDEX "users_email_live_key" ON "users" (lower("email")) WHERE "email" IS NOT NULL AND "archived_at" IS NULL;--> statement-breakpoint
CREATE INDEX "categories_row_version_idx" ON "categories" ("row_version");--> statement-breakpoint
CREATE INDEX "categories_parent_id_idx" ON "categories" ("parent_id");--> statement-breakpoint
CREATE INDEX "product_tax_rates_tax_rate_id_idx" ON "product_tax_rates" ("tax_rate_id");--> statement-breakpoint
CREATE INDEX "product_tax_rates_row_version_idx" ON "product_tax_rates" ("row_version");--> statement-breakpoint
CREATE INDEX "products_row_version_idx" ON "products" ("row_version");--> statement-breakpoint
CREATE INDEX "products_category_id_idx" ON "products" ("category_id");--> statement-breakpoint
CREATE INDEX "tax_rates_row_version_idx" ON "tax_rates" ("row_version");--> statement-breakpoint
CREATE INDEX "variants_row_version_idx" ON "variants" ("row_version");--> statement-breakpoint
CREATE INDEX "variants_product_id_idx" ON "variants" ("product_id");--> statement-breakpoint
CREATE UNIQUE INDEX "variants_sku_live_key" ON "variants" ("sku") WHERE "sku" IS NOT NULL AND "archived_at" IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "variants_barcode_live_key" ON "variants" ("barcode") WHERE "barcode" IS NOT NULL AND "archived_at" IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "variants_default_live_key" ON "variants" ("product_id") WHERE "is_default" AND "archived_at" IS NULL;--> statement-breakpoint
CREATE INDEX "order_item_taxes_row_version_idx" ON "order_item_taxes" ("row_version");--> statement-breakpoint
CREATE INDEX "order_item_taxes_tax_rate_id_idx" ON "order_item_taxes" ("tax_rate_id");--> statement-breakpoint
CREATE INDEX "order_items_row_version_idx" ON "order_items" ("row_version");--> statement-breakpoint
CREATE INDEX "order_items_variant_id_idx" ON "order_items" ("variant_id");--> statement-breakpoint
CREATE INDEX "order_items_product_id_idx" ON "order_items" ("product_id");--> statement-breakpoint
CREATE INDEX "order_items_category_id_idx" ON "order_items" ("category_id");--> statement-breakpoint
CREATE INDEX "order_items_original_item_id_idx" ON "order_items" ("original_item_id");--> statement-breakpoint
CREATE INDEX "order_items_voided_by_user_id_idx" ON "order_items" ("voided_by_user_id");--> statement-breakpoint
CREATE INDEX "order_status_events_order_id_idx" ON "order_status_events" ("order_id");--> statement-breakpoint
CREATE INDEX "order_status_events_user_id_idx" ON "order_status_events" ("user_id");--> statement-breakpoint
CREATE INDEX "order_status_events_till_id_idx" ON "order_status_events" ("till_id");--> statement-breakpoint
CREATE INDEX "orders_row_version_idx" ON "orders" ("row_version");--> statement-breakpoint
CREATE INDEX "orders_branch_id_business_date_idx" ON "orders" ("branch_id","business_date");--> statement-breakpoint
CREATE INDEX "orders_branch_id_occurred_at_idx" ON "orders" ("branch_id","occurred_at");--> statement-breakpoint
CREATE INDEX "orders_till_id_idx" ON "orders" ("till_id");--> statement-breakpoint
CREATE INDEX "orders_user_id_idx" ON "orders" ("user_id");--> statement-breakpoint
CREATE INDEX "orders_original_order_id_idx" ON "orders" ("original_order_id");--> statement-breakpoint
CREATE INDEX "orders_voided_by_user_id_idx" ON "orders" ("voided_by_user_id");--> statement-breakpoint
CREATE INDEX "payment_providers_row_version_idx" ON "payment_providers" ("row_version");--> statement-breakpoint
CREATE UNIQUE INDEX "payment_providers_key_live_key" ON "payment_providers" ("key") WHERE "archived_at" IS NULL;--> statement-breakpoint
CREATE INDEX "payments_row_version_idx" ON "payments" ("row_version");--> statement-breakpoint
CREATE UNIQUE INDEX "payments_provider_ref_key" ON "payments" ("provider_id","provider_ref") WHERE "provider_id" IS NOT NULL AND "provider_ref" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "payments_order_id_idx" ON "payments" ("order_id");--> statement-breakpoint
CREATE INDEX "payments_provider_id_idx" ON "payments" ("provider_id");--> statement-breakpoint
CREATE INDEX "payments_refund_of_payment_id_idx" ON "payments" ("refund_of_payment_id");--> statement-breakpoint
CREATE INDEX "payments_user_id_idx" ON "payments" ("user_id");--> statement-breakpoint
CREATE INDEX "payments_approved_by_user_id_idx" ON "payments" ("approved_by_user_id");--> statement-breakpoint
CREATE INDEX "payments_till_id_idx" ON "payments" ("till_id");--> statement-breakpoint
CREATE INDEX "sync_receipts_till_id_idx" ON "sync_receipts" ("till_id");--> statement-breakpoint
CREATE INDEX "audit_log_entity_entity_id_idx" ON "audit_log" ("entity","entity_id");--> statement-breakpoint
CREATE INDEX "audit_log_occurred_at_idx" ON "audit_log" ("occurred_at");--> statement-breakpoint
CREATE INDEX "audit_log_actor_user_id_idx" ON "audit_log" ("actor_user_id");--> statement-breakpoint
CREATE INDEX "audit_log_till_id_idx" ON "audit_log" ("till_id");--> statement-breakpoint
ALTER TABLE "invoice_counters" ADD CONSTRAINT "invoice_counters_branch_id_branches_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id");--> statement-breakpoint
ALTER TABLE "tills" ADD CONSTRAINT "tills_branch_id_branches_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id");--> statement-breakpoint
ALTER TABLE "user_branches" ADD CONSTRAINT "user_branches_user_id_users_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id");--> statement-breakpoint
ALTER TABLE "user_branches" ADD CONSTRAINT "user_branches_branch_id_branches_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id");--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_role_id_roles_id_fkey" FOREIGN KEY ("role_id") REFERENCES "roles"("id");--> statement-breakpoint
ALTER TABLE "categories" ADD CONSTRAINT "categories_parent_id_categories_id_fkey" FOREIGN KEY ("parent_id") REFERENCES "categories"("id");--> statement-breakpoint
ALTER TABLE "product_tax_rates" ADD CONSTRAINT "product_tax_rates_product_id_products_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id");--> statement-breakpoint
ALTER TABLE "product_tax_rates" ADD CONSTRAINT "product_tax_rates_tax_rate_id_tax_rates_id_fkey" FOREIGN KEY ("tax_rate_id") REFERENCES "tax_rates"("id");--> statement-breakpoint
ALTER TABLE "products" ADD CONSTRAINT "products_category_id_categories_id_fkey" FOREIGN KEY ("category_id") REFERENCES "categories"("id");--> statement-breakpoint
ALTER TABLE "variants" ADD CONSTRAINT "variants_product_id_products_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id");--> statement-breakpoint
ALTER TABLE "order_item_taxes" ADD CONSTRAINT "order_item_taxes_order_item_id_order_items_id_fkey" FOREIGN KEY ("order_item_id") REFERENCES "order_items"("id");--> statement-breakpoint
ALTER TABLE "order_item_taxes" ADD CONSTRAINT "order_item_taxes_tax_rate_id_tax_rates_id_fkey" FOREIGN KEY ("tax_rate_id") REFERENCES "tax_rates"("id");--> statement-breakpoint
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_order_id_orders_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id");--> statement-breakpoint
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_variant_id_variants_id_fkey" FOREIGN KEY ("variant_id") REFERENCES "variants"("id");--> statement-breakpoint
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_product_id_products_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id");--> statement-breakpoint
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_category_id_categories_id_fkey" FOREIGN KEY ("category_id") REFERENCES "categories"("id");--> statement-breakpoint
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_original_item_id_order_items_id_fkey" FOREIGN KEY ("original_item_id") REFERENCES "order_items"("id");--> statement-breakpoint
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_voided_by_user_id_users_id_fkey" FOREIGN KEY ("voided_by_user_id") REFERENCES "users"("id");--> statement-breakpoint
ALTER TABLE "order_status_events" ADD CONSTRAINT "order_status_events_order_id_orders_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id");--> statement-breakpoint
ALTER TABLE "order_status_events" ADD CONSTRAINT "order_status_events_user_id_users_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id");--> statement-breakpoint
ALTER TABLE "order_status_events" ADD CONSTRAINT "order_status_events_till_id_tills_id_fkey" FOREIGN KEY ("till_id") REFERENCES "tills"("id");--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_branch_id_branches_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id");--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_till_id_tills_id_fkey" FOREIGN KEY ("till_id") REFERENCES "tills"("id");--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_user_id_users_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id");--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_original_order_id_orders_id_fkey" FOREIGN KEY ("original_order_id") REFERENCES "orders"("id");--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_voided_by_user_id_users_id_fkey" FOREIGN KEY ("voided_by_user_id") REFERENCES "users"("id");--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_order_id_orders_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id");--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_provider_id_payment_providers_id_fkey" FOREIGN KEY ("provider_id") REFERENCES "payment_providers"("id");--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_refund_of_payment_id_payments_id_fkey" FOREIGN KEY ("refund_of_payment_id") REFERENCES "payments"("id");--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_user_id_users_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id");--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_approved_by_user_id_users_id_fkey" FOREIGN KEY ("approved_by_user_id") REFERENCES "users"("id");--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_till_id_tills_id_fkey" FOREIGN KEY ("till_id") REFERENCES "tills"("id");--> statement-breakpoint
ALTER TABLE "sync_receipts" ADD CONSTRAINT "sync_receipts_till_id_tills_id_fkey" FOREIGN KEY ("till_id") REFERENCES "tills"("id");--> statement-breakpoint
ALTER TABLE "audit_log" ADD CONSTRAINT "audit_log_actor_user_id_users_id_fkey" FOREIGN KEY ("actor_user_id") REFERENCES "users"("id");--> statement-breakpoint
ALTER TABLE "audit_log" ADD CONSTRAINT "audit_log_till_id_tills_id_fkey" FOREIGN KEY ("till_id") REFERENCES "tills"("id");