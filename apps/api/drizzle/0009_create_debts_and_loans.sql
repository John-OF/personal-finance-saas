CREATE TABLE "contacts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"name" text NOT NULL,
	"phone" text,
	"note" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "contacts_user_id_id_unique" UNIQUE("user_id","id"),
	CONSTRAINT "contacts_name_length" CHECK (char_length("contacts"."name") between 1 and 60),
	CONSTRAINT "contacts_phone_format" CHECK ("contacts"."phone" ~ '^\+[1-9][0-9]{7,14}$'),
	CONSTRAINT "contacts_note_length" CHECK (char_length("contacts"."note") <= 120)
);
--> statement-breakpoint
ALTER TABLE "contacts" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "debt_adjustments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"debt_id" uuid NOT NULL,
	"date" date NOT NULL,
	"amount_cents" bigint NOT NULL,
	"reason" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "debt_adjustments_amount_cents_range" CHECK ("debt_adjustments"."amount_cents" <> 0 and "debt_adjustments"."amount_cents" between -99999999999 and 99999999999),
	CONSTRAINT "debt_adjustments_reason_length" CHECK (char_length("debt_adjustments"."reason") between 1 and 80)
);
--> statement-breakpoint
ALTER TABLE "debt_adjustments" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "debts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"name" text NOT NULL,
	"type" text NOT NULL,
	"contact_id" uuid,
	"opening_balance_cents" bigint NOT NULL,
	"opening_date" date NOT NULL,
	"annual_rate_bp" integer DEFAULT 0 NOT NULL,
	"installment_cents" bigint,
	"payment_frequency" text DEFAULT 'monthly' NOT NULL,
	"next_payment_date" date,
	"note" text DEFAULT '' NOT NULL,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "debts_user_id_id_unique" UNIQUE("user_id","id"),
	CONSTRAINT "debts_name_length" CHECK (char_length("debts"."name") between 1 and 40),
	CONSTRAINT "debts_type_valid" CHECK ("debts"."type" in ('bank_loan', 'informal', 'mortgage', 'vehicle', 'student', 'other')),
	CONSTRAINT "debts_payment_frequency_valid" CHECK ("debts"."payment_frequency" in ('weekly', 'biweekly', 'semimonthly', 'monthly')),
	CONSTRAINT "debts_opening_balance_cents_range" CHECK ("debts"."opening_balance_cents" between 1 and 99999999999),
	CONSTRAINT "debts_installment_cents_range" CHECK ("debts"."installment_cents" is null or "debts"."installment_cents" between 1 and 99999999999),
	CONSTRAINT "debts_annual_rate_bp_range" CHECK ("debts"."annual_rate_bp" between 0 and 100000),
	CONSTRAINT "debts_note_length" CHECK (char_length("debts"."note") <= 200)
);
--> statement-breakpoint
ALTER TABLE "debts" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "loans" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"contact_id" uuid NOT NULL,
	"amount_cents" bigint NOT NULL,
	"date" date NOT NULL,
	"expected_return_date" date,
	"annual_rate_bp" integer DEFAULT 0 NOT NULL,
	"installment_cents" bigint,
	"payment_frequency" text DEFAULT 'monthly' NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"written_off_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "loans_user_id_id_unique" UNIQUE("user_id","id"),
	CONSTRAINT "loans_amount_cents_range" CHECK ("loans"."amount_cents" between 1 and 99999999999),
	CONSTRAINT "loans_installment_cents_range" CHECK ("loans"."installment_cents" is null or "loans"."installment_cents" between 1 and 99999999999),
	CONSTRAINT "loans_annual_rate_bp_range" CHECK ("loans"."annual_rate_bp" between 0 and 100000),
	CONSTRAINT "loans_payment_frequency_valid" CHECK ("loans"."payment_frequency" in ('weekly', 'biweekly', 'semimonthly', 'monthly')),
	CONSTRAINT "loans_expected_return_date_after_date" CHECK ("loans"."expected_return_date" is null or "loans"."expected_return_date" >= "loans"."date"),
	CONSTRAINT "loans_note_length" CHECK (char_length("loans"."note") <= 200)
);
--> statement-breakpoint
ALTER TABLE "loans" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "transactions" DROP CONSTRAINT "transactions_kind_valid";--> statement-breakpoint
ALTER TABLE "transactions" DROP CONSTRAINT "transactions_kind_fields";--> statement-breakpoint
ALTER TABLE "transactions" ADD COLUMN "debt_id" uuid;--> statement-breakpoint
ALTER TABLE "transactions" ADD COLUMN "loan_id" uuid;--> statement-breakpoint
ALTER TABLE "transactions" ADD COLUMN "interest_cents" bigint;--> statement-breakpoint
ALTER TABLE "contacts" ADD CONSTRAINT "contacts_user_id_profiles_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "debt_adjustments" ADD CONSTRAINT "debt_adjustments_debt_fk" FOREIGN KEY ("user_id","debt_id") REFERENCES "public"."debts"("user_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "debts" ADD CONSTRAINT "debts_user_id_profiles_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "debts" ADD CONSTRAINT "debts_contact_fk" FOREIGN KEY ("user_id","contact_id") REFERENCES "public"."contacts"("user_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "loans" ADD CONSTRAINT "loans_user_id_profiles_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "loans" ADD CONSTRAINT "loans_contact_fk" FOREIGN KEY ("user_id","contact_id") REFERENCES "public"."contacts"("user_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "contacts_user_id_name_unique" ON "contacts" USING btree ("user_id",lower("name"));--> statement-breakpoint
CREATE INDEX "debt_adjustments_debt_id_date_idx" ON "debt_adjustments" USING btree ("debt_id","date");--> statement-breakpoint
CREATE INDEX "loans_user_id_date_idx" ON "loans" USING btree ("user_id","date");--> statement-breakpoint
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_debt_fk" FOREIGN KEY ("user_id","debt_id") REFERENCES "public"."debts"("user_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_loan_fk" FOREIGN KEY ("user_id","loan_id") REFERENCES "public"."loans"("user_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "transactions_debt_id_date_idx" ON "transactions" USING btree ("debt_id","date") WHERE "transactions"."debt_id" is not null;--> statement-breakpoint
CREATE INDEX "transactions_loan_id_date_idx" ON "transactions" USING btree ("loan_id","date") WHERE "transactions"."loan_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "transactions_debt_disbursement_unique" ON "transactions" USING btree ("debt_id") WHERE "transactions"."kind" = 'debt_disbursement';--> statement-breakpoint
CREATE UNIQUE INDEX "transactions_loan_disbursement_unique" ON "transactions" USING btree ("loan_id") WHERE "transactions"."kind" = 'loan_disbursement';--> statement-breakpoint
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_interest_cents_range" CHECK (case when "transactions"."kind" in ('debt_payment', 'loan_collection')
        then "transactions"."interest_cents" is not null and "transactions"."interest_cents" between 0 and "transactions"."amount_cents"
        else "transactions"."interest_cents" is null end);--> statement-breakpoint
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_kind_valid" CHECK ("transactions"."kind" in ('income', 'expense', 'transfer', 'debt_disbursement', 'debt_payment', 'loan_disbursement', 'loan_collection'));--> statement-breakpoint
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_kind_fields" CHECK (case
        when "transactions"."kind" = 'transfer'
          then "transactions"."to_account_id" is not null and "transactions"."to_account_id" <> "transactions"."account_id" and "transactions"."category_id" is null
        when "transactions"."kind" in ('income', 'expense')
          then "transactions"."to_account_id" is null and "transactions"."category_id" is not null
        else "transactions"."to_account_id" is null and "transactions"."category_id" is null end
        and ("transactions"."debt_id" is not null) = ("transactions"."kind" in ('debt_disbursement', 'debt_payment'))
        and ("transactions"."loan_id" is not null) = ("transactions"."kind" in ('loan_disbursement', 'loan_collection')));--> statement-breakpoint
CREATE POLICY "contacts_select_own" ON "contacts" AS PERMISSIVE FOR SELECT TO public USING ("contacts"."user_id" = nullif(current_setting('app.user_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "contacts_insert_own" ON "contacts" AS PERMISSIVE FOR INSERT TO public WITH CHECK ("contacts"."user_id" = nullif(current_setting('app.user_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "contacts_update_own" ON "contacts" AS PERMISSIVE FOR UPDATE TO public USING ("contacts"."user_id" = nullif(current_setting('app.user_id', true), '')::uuid) WITH CHECK ("contacts"."user_id" = nullif(current_setting('app.user_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "contacts_delete_own" ON "contacts" AS PERMISSIVE FOR DELETE TO public USING ("contacts"."user_id" = nullif(current_setting('app.user_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "debt_adjustments_select_own" ON "debt_adjustments" AS PERMISSIVE FOR SELECT TO public USING ("debt_adjustments"."user_id" = nullif(current_setting('app.user_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "debt_adjustments_insert_own" ON "debt_adjustments" AS PERMISSIVE FOR INSERT TO public WITH CHECK ("debt_adjustments"."user_id" = nullif(current_setting('app.user_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "debt_adjustments_update_own" ON "debt_adjustments" AS PERMISSIVE FOR UPDATE TO public USING ("debt_adjustments"."user_id" = nullif(current_setting('app.user_id', true), '')::uuid) WITH CHECK ("debt_adjustments"."user_id" = nullif(current_setting('app.user_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "debt_adjustments_delete_own" ON "debt_adjustments" AS PERMISSIVE FOR DELETE TO public USING ("debt_adjustments"."user_id" = nullif(current_setting('app.user_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "debts_select_own" ON "debts" AS PERMISSIVE FOR SELECT TO public USING ("debts"."user_id" = nullif(current_setting('app.user_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "debts_insert_own" ON "debts" AS PERMISSIVE FOR INSERT TO public WITH CHECK ("debts"."user_id" = nullif(current_setting('app.user_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "debts_update_own" ON "debts" AS PERMISSIVE FOR UPDATE TO public USING ("debts"."user_id" = nullif(current_setting('app.user_id', true), '')::uuid) WITH CHECK ("debts"."user_id" = nullif(current_setting('app.user_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "debts_delete_own" ON "debts" AS PERMISSIVE FOR DELETE TO public USING ("debts"."user_id" = nullif(current_setting('app.user_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "loans_select_own" ON "loans" AS PERMISSIVE FOR SELECT TO public USING ("loans"."user_id" = nullif(current_setting('app.user_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "loans_insert_own" ON "loans" AS PERMISSIVE FOR INSERT TO public WITH CHECK ("loans"."user_id" = nullif(current_setting('app.user_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "loans_update_own" ON "loans" AS PERMISSIVE FOR UPDATE TO public USING ("loans"."user_id" = nullif(current_setting('app.user_id', true), '')::uuid) WITH CHECK ("loans"."user_id" = nullif(current_setting('app.user_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "loans_delete_own" ON "loans" AS PERMISSIVE FOR DELETE TO public USING ("loans"."user_id" = nullif(current_setting('app.user_id', true), '')::uuid);