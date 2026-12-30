CREATE TABLE "readings" (
	"payment_id" uuid PRIMARY KEY NOT NULL,
	"lines" jsonb NOT NULL,
	"found" jsonb NOT NULL,
	"saved" jsonb NOT NULL,
	"checked" boolean NOT NULL,
	"reader" text NOT NULL,
	"phone" text,
	"app" text NOT NULL,
	"time_zone" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "readings" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "readings" ADD CONSTRAINT "readings_payment_id_payments_id_fk" FOREIGN KEY ("payment_id") REFERENCES "public"."payments"("id") ON DELETE cascade ON UPDATE no action;