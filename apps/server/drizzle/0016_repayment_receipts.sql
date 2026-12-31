CREATE TABLE "repayments" (
	"user_id" uuid NOT NULL,
	"upi_ref" text NOT NULL,
	CONSTRAINT "repayments_user_id_upi_ref_pk" PRIMARY KEY("user_id","upi_ref")
);
--> statement-breakpoint
ALTER TABLE "repayments" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "repayments" ADD CONSTRAINT "repayments_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;