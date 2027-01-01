CREATE TABLE "group_votes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"group_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"yes" uuid[] NOT NULL,
	"created_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "group_votes" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "notices" ADD COLUMN "vote_id" uuid;--> statement-breakpoint
ALTER TABLE "group_votes" ADD CONSTRAINT "group_votes_group_id_groups_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."groups"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "group_votes" ADD CONSTRAINT "group_votes_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "group_votes_about" ON "group_votes" USING btree ("group_id","user_id");--> statement-breakpoint
ALTER TABLE "notices" ADD CONSTRAINT "notices_vote_id_group_votes_id_fk" FOREIGN KEY ("vote_id") REFERENCES "public"."group_votes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "notices_vote" ON "notices" USING btree ("vote_id");