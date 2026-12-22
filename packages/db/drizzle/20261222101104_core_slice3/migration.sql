CREATE UNIQUE INDEX "orders_invoice_no_key" ON "orders" ("branch_id","invoice_series","invoice_no") WHERE "invoice_no" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "orders" DROP CONSTRAINT "orders_branch_id_invoice_series_invoice_no_key";--> statement-breakpoint
ALTER TABLE "business" ADD COLUMN "pull_epoch" uuid DEFAULT uuidv7() NOT NULL;
