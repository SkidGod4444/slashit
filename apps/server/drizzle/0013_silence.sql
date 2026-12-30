ALTER TABLE "devices" ADD COLUMN "asks" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "shares" ADD COLUMN "claim_ends" timestamp with time zone;