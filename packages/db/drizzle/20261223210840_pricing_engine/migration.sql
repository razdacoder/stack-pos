ALTER TABLE "order_discounts" ADD COLUMN "position" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "order_items" ADD COLUMN "charge_key" text;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "pricing_version" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "order_discounts" ADD CONSTRAINT "order_discounts_position_check" CHECK ("position" >= 0);--> statement-breakpoint
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_charge_key_check" CHECK ("charge_key" IS NULL OR "charge_key" ~ '^[a-z][a-z0-9_]{1,30}[.][a-z][a-z0-9_]{1,30}$');--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_pricing_version_check" CHECK ("pricing_version" >= 1);