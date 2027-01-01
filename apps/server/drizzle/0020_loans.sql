CREATE TABLE "loan_requests" (
	"id" uuid PRIMARY KEY NOT NULL,
	"from_id" uuid NOT NULL,
	"to_id" uuid NOT NULL,
	"payment_id" uuid,
	"amount_paise" integer NOT NULL,
	"due_on" date NOT NULL,
	"note" text,
	"adjusts" boolean NOT NULL,
	"state" text DEFAULT 'asked' NOT NULL,
	"changed_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "loan_requests_amount_paise_check" CHECK ("loan_requests"."amount_paise" > 0)
);
--> statement-breakpoint
ALTER TABLE "loan_requests" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "notices" ADD COLUMN "loan_id" uuid;--> statement-breakpoint
ALTER TABLE "payments" ADD COLUMN "due_on" date;--> statement-breakpoint
ALTER TABLE "payments" ADD COLUMN "adjusts" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "loan_requests" ADD CONSTRAINT "loan_requests_from_id_users_id_fk" FOREIGN KEY ("from_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "loan_requests" ADD CONSTRAINT "loan_requests_to_id_users_id_fk" FOREIGN KEY ("to_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "loan_requests" ADD CONSTRAINT "loan_requests_payment_id_payments_id_fk" FOREIGN KEY ("payment_id") REFERENCES "public"."payments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "loan_requests_open" ON "loan_requests" USING btree ("from_id","to_id") WHERE "loan_requests"."payment_id" IS NULL AND "loan_requests"."state" IN ('asked', 'accepted');--> statement-breakpoint
CREATE UNIQUE INDEX "loan_requests_later" ON "loan_requests" USING btree ("payment_id") WHERE "loan_requests"."state" = 'asked';--> statement-breakpoint
CREATE INDEX "loan_requests_from" ON "loan_requests" USING btree ("from_id","created_at");--> statement-breakpoint
CREATE INDEX "loan_requests_to" ON "loan_requests" USING btree ("to_id");--> statement-breakpoint
ALTER TABLE "notices" ADD CONSTRAINT "notices_loan_id_loan_requests_id_fk" FOREIGN KEY ("loan_id") REFERENCES "public"."loan_requests"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "notices_loan" ON "notices" USING btree ("loan_id");