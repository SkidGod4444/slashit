CREATE TABLE "monthly_splits" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"template_id" uuid NOT NULL,
	"day" integer NOT NULL,
	"next_at" timestamp with time zone NOT NULL,
	"left_ids" uuid[] DEFAULT '{}' NOT NULL,
	CONSTRAINT "monthly_splits_template_id_unique" UNIQUE("template_id"),
	CONSTRAINT "monthly_day" CHECK ("monthly_splits"."day" BETWEEN 1 AND 31)
);
--> statement-breakpoint
ALTER TABLE "monthly_splits" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "split_months" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"repeat_id" uuid NOT NULL,
	"month" text NOT NULL,
	"due_at" timestamp with time zone NOT NULL,
	"asked_at" timestamp with time zone NOT NULL,
	"remind_at" timestamp with time zone,
	"payment_id" uuid,
	CONSTRAINT "split_months_payment_id_unique" UNIQUE("payment_id"),
	CONSTRAINT "once_each_month" UNIQUE("repeat_id","month")
);
--> statement-breakpoint
ALTER TABLE "split_months" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "notices" ADD COLUMN "month_id" uuid;--> statement-breakpoint
ALTER TABLE "monthly_splits" ADD CONSTRAINT "monthly_splits_template_id_payments_id_fk" FOREIGN KEY ("template_id") REFERENCES "public"."payments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "split_months" ADD CONSTRAINT "split_months_repeat_id_monthly_splits_id_fk" FOREIGN KEY ("repeat_id") REFERENCES "public"."monthly_splits"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "split_months" ADD CONSTRAINT "split_months_payment_id_payments_id_fk" FOREIGN KEY ("payment_id") REFERENCES "public"."payments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "monthly_due" ON "monthly_splits" USING btree ("next_at");--> statement-breakpoint
CREATE INDEX "monthly_reminders" ON "split_months" USING btree ("remind_at");--> statement-breakpoint
ALTER TABLE "notices" ADD CONSTRAINT "notices_month_id_split_months_id_fk" FOREIGN KEY ("month_id") REFERENCES "public"."split_months"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notices" ADD CONSTRAINT "notices_month_id_unique" UNIQUE("month_id");