CREATE TABLE "group_transfers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"group_id" uuid NOT NULL,
	"from_id" uuid NOT NULL,
	"to_id" uuid NOT NULL,
	"paise" bigint NOT NULL,
	"covers" jsonb NOT NULL,
	"rest_paise" bigint NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "group_transfers_paise_check" CHECK ("group_transfers"."paise" > 0 AND "group_transfers"."rest_paise" BETWEEN 0 AND "group_transfers"."paise")
);
--> statement-breakpoint
ALTER TABLE "group_transfers" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "group_members" ADD COLUMN "simplify" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "notices" ADD COLUMN "transfer_id" uuid;--> statement-breakpoint
ALTER TABLE "payments" ADD COLUMN "group_credit" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "shares" ADD COLUMN "group_paid_paise" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "shares" ADD COLUMN "held_paise" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "group_transfers" ADD CONSTRAINT "group_transfers_group_id_groups_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."groups"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "group_transfers" ADD CONSTRAINT "group_transfers_from_id_users_id_fk" FOREIGN KEY ("from_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "group_transfers" ADD CONSTRAINT "group_transfers_to_id_users_id_fk" FOREIGN KEY ("to_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "group_transfers_group" ON "group_transfers" USING btree ("group_id");--> statement-breakpoint
ALTER TABLE "notices" ADD CONSTRAINT "notices_transfer_id_group_transfers_id_fk" FOREIGN KEY ("transfer_id") REFERENCES "public"."group_transfers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "notices_transfer" ON "notices" USING btree ("transfer_id");--> statement-breakpoint
ALTER TABLE "shares" ADD CONSTRAINT "shares_group_paid_check" CHECK ("shares"."group_paid_paise" >= 0 AND "shares"."held_paise" >= 0 AND "shares"."held_paise" <= "shares"."amount_paise" - "shares"."group_paid_paise");