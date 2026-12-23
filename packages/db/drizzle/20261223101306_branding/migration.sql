ALTER TABLE "business" ADD COLUMN "locale" text DEFAULT 'en-NG' NOT NULL;--> statement-breakpoint
ALTER TABLE "business" ADD COLUMN "brand_accent" text;--> statement-breakpoint
ALTER TABLE "business" ADD COLUMN "logo_key" text;--> statement-breakpoint
ALTER TABLE "business" ADD COLUMN "logo_mime" text;--> statement-breakpoint
ALTER TABLE "business" ADD COLUMN "logo_width" integer;--> statement-breakpoint
ALTER TABLE "business" ADD COLUMN "logo_height" integer;--> statement-breakpoint
ALTER TABLE "business" ADD COLUMN "logo_size_bytes" integer;--> statement-breakpoint
ALTER TABLE "business" ADD CONSTRAINT "business_brand_accent_check" CHECK ("brand_accent" ~ '^#[0-9a-f]{6}$');--> statement-breakpoint
ALTER TABLE "business" ADD CONSTRAINT "business_logo_mime_check" CHECK ("logo_mime" IN ('image/png', 'image/webp'));--> statement-breakpoint
ALTER TABLE "business" ADD CONSTRAINT "business_logo_width_check" CHECK ("logo_width" BETWEEN 1 AND 1024);--> statement-breakpoint
ALTER TABLE "business" ADD CONSTRAINT "business_logo_height_check" CHECK ("logo_height" BETWEEN 1 AND 1024);--> statement-breakpoint
ALTER TABLE "business" ADD CONSTRAINT "business_logo_size_bytes_check" CHECK ("logo_size_bytes" BETWEEN 1 AND 262144);--> statement-breakpoint
ALTER TABLE "business" ADD CONSTRAINT "business_logo_all_or_none" CHECK (num_nulls("logo_key", "logo_mime", "logo_width", "logo_height", "logo_size_bytes") IN (0, 5));