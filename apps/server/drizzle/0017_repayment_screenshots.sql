ALTER TABLE "repayments" ADD COLUMN "image" text;--> statement-breakpoint
ALTER TABLE "repayments" ADD COLUMN "reading" jsonb;--> statement-breakpoint
ALTER TABLE "repayments" ADD COLUMN "saved" jsonb;--> statement-breakpoint
ALTER TABLE "repayments" ADD COLUMN "created_at" timestamp with time zone DEFAULT now() NOT NULL;