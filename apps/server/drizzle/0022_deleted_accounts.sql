ALTER TABLE "notices" ADD COLUMN "friend_id" uuid;--> statement-breakpoint
ALTER TABLE "people" ADD COLUMN "phone_typed" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "deletes_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "deleted_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "return_mark" text;--> statement-breakpoint
ALTER TABLE "notices" ADD CONSTRAINT "notices_friend_id_users_id_fk" FOREIGN KEY ("friend_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;