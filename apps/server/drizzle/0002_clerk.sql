-- Clerk signs people in from here on, by email. Accounts from before keep their data, but have no address, so nobody can sign in to them.
-- Friends are linked to an account by its proved address, or by a shared group or payment. Equal numbers link nobody, because numbers are not checked any more.
-- Phones have to be told about again, which the app does when it is opened.
DELETE FROM "devices";--> statement-breakpoint
ALTER TABLE "devices" DROP CONSTRAINT "devices_token_hash_sessions_token_hash_fk";--> statement-breakpoint
DROP INDEX "devices_session";--> statement-breakpoint
ALTER TABLE "devices" DROP COLUMN "token_hash";--> statement-breakpoint
DROP TABLE "login_codes" CASCADE;--> statement-breakpoint
DROP TABLE "sessions" CASCADE;--> statement-breakpoint
ALTER TABLE "users" DROP CONSTRAINT "users_phone_unique";--> statement-breakpoint
ALTER TABLE "users" ALTER COLUMN "phone" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "devices" ADD COLUMN "user_id" uuid NOT NULL;--> statement-breakpoint
ALTER TABLE "devices" ADD COLUMN "session_id" text NOT NULL;--> statement-breakpoint
ALTER TABLE "people" ADD COLUMN "email" text;--> statement-breakpoint
ALTER TABLE "people" ADD COLUMN "account_id" uuid;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "clerk_id" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "email" text;--> statement-breakpoint
ALTER TABLE "devices" ADD CONSTRAINT "devices_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "people" ADD CONSTRAINT "people_account_id_users_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "devices_user" ON "devices" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "people_owner_email" ON "people" USING btree ("owner_id","email") WHERE "people"."email" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "people_owner_account" ON "people" USING btree ("owner_id","account_id") WHERE "people"."account_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "people_email" ON "people" USING btree ("email");--> statement-breakpoint
CREATE INDEX "people_account" ON "people" USING btree ("account_id");--> statement-breakpoint
CREATE INDEX "users_phone" ON "users" USING btree ("phone");--> statement-breakpoint
CREATE INDEX "devices_session" ON "devices" USING btree ("session_id");--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_clerk_id_unique" UNIQUE("clerk_id");--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_email_unique" UNIQUE("email");
