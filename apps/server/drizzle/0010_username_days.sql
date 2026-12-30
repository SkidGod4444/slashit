ALTER TABLE "users" ADD COLUMN "username_at" timestamp with time zone;--> statement-breakpoint
-- Usernames came on the same day, so their 30 days start now.
UPDATE "users" SET "username_at" = now() WHERE "username" IS NOT NULL;