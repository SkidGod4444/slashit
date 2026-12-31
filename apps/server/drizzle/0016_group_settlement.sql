ALTER TABLE "group_members" ADD COLUMN "simplify" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "groups" ADD COLUMN "pending" jsonb;--> statement-breakpoint
ALTER TABLE "payments" ADD COLUMN "group_credit" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "shares" ADD COLUMN "group_paid_paise" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "shares" ADD COLUMN "reserved" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "shares" ADD CONSTRAINT "shares_group_paid_check" CHECK ("shares"."group_paid_paise" BETWEEN 0 AND "shares"."amount_paise");