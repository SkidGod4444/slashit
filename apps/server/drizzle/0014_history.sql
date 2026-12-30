CREATE TABLE "history" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "history_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"payment_id" uuid NOT NULL,
	"payer_id" uuid NOT NULL,
	"person_id" uuid NOT NULL,
	"actor_id" uuid,
	"kind" text NOT NULL,
	"title" text NOT NULL,
	"amount_paise" integer NOT NULL,
	"was_paise" integer,
	"change_paise" integer NOT NULL,
	"created_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "history" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "history" ADD CONSTRAINT "history_payer_id_users_id_fk" FOREIGN KEY ("payer_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "history" ADD CONSTRAINT "history_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "history" ADD CONSTRAINT "history_actor_id_users_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "history_payer" ON "history" USING btree ("payer_id","person_id");--> statement-breakpoint
CREATE INDEX "history_person" ON "history" USING btree ("person_id");--> statement-breakpoint
-- What is still known of the time before there was a history: when each share was added, and when it was said or marked to be paid.
INSERT INTO "history" ("payment_id", "payer_id", "person_id", "actor_id", "kind", "title", "amount_paise", "change_paise", "created_at")
SELECT p."id", p."payer_id", s."person_id", step."actor", step."kind", COALESCE(p."note", p."payee", 'Payment'), s."amount_paise", step."change", step."at"
FROM "shares" s
JOIN "payments" p ON p."id" = s."payment_id"
CROSS JOIN LATERAL (
	SELECT 'added' AS "kind", p."payer_id" AS "actor", s."amount_paise" AS "change", p."created_at" AS "at", 0 AS "place"
	UNION ALL SELECT 'paid', s."settled_by", -s."amount_paise", GREATEST(s."settled_at", p."created_at"), 1 WHERE s."settled_at" IS NOT NULL
	UNION ALL SELECT 'said', s."claimed_by", 0, GREATEST(s."claimed_at", p."created_at"), 1 WHERE s."settled_at" IS NULL AND s."claimed_at" IS NOT NULL
) step
ORDER BY step."at", step."place", p."id", s."position";
