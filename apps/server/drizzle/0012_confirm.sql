ALTER TABLE "notices" ADD COLUMN "share_ids" uuid[];--> statement-breakpoint
ALTER TABLE "shares" ADD COLUMN "claimed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "shares" ADD COLUMN "claimed_by" uuid;--> statement-breakpoint
-- Nobody is asked about splits from before there was a question.
ALTER TABLE "shares" ADD COLUMN "agreed" boolean DEFAULT true;--> statement-breakpoint
ALTER TABLE "shares" ALTER COLUMN "agreed" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "shares" ADD CONSTRAINT "shares_claimed_by_users_id_fk" FOREIGN KEY ("claimed_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;