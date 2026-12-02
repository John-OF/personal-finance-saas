CREATE TABLE "budgets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"category_id" uuid NOT NULL,
	"category_kind" text DEFAULT 'expense' NOT NULL,
	"start_month" text NOT NULL,
	"amount_cents" bigint,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "budgets_user_id_category_id_start_month_unique" UNIQUE("user_id","category_id","start_month"),
	CONSTRAINT "budgets_category_kind_expense" CHECK ("budgets"."category_kind" = 'expense'),
	CONSTRAINT "budgets_start_month_format" CHECK ("budgets"."start_month" ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
	CONSTRAINT "budgets_amount_cents_range" CHECK ("budgets"."amount_cents" is null or "budgets"."amount_cents" between 1 and 99999999999)
);
--> statement-breakpoint
ALTER TABLE "budgets" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "goal_contributions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"goal_id" uuid NOT NULL,
	"date" date NOT NULL,
	"amount_cents" bigint NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"transaction_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "goal_contributions_amount_cents_range" CHECK ("goal_contributions"."amount_cents" <> 0 and "goal_contributions"."amount_cents" between -99999999999 and 99999999999),
	CONSTRAINT "goal_contributions_note_length" CHECK (char_length("goal_contributions"."note") <= 120)
);
--> statement-breakpoint
ALTER TABLE "goal_contributions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "goals" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"type" text NOT NULL,
	"name" text NOT NULL,
	"target_cents" bigint,
	"emergency_months" smallint,
	"target_date" date,
	"account_id" uuid,
	"initial_saved_cents" bigint DEFAULT 0 NOT NULL,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "goals_user_id_id_unique" UNIQUE("user_id","id"),
	CONSTRAINT "goals_name_length" CHECK (char_length("goals"."name") between 1 and 40),
	CONSTRAINT "goals_type_valid" CHECK ("goals"."type" in ('custom', 'emergency_fund')),
	CONSTRAINT "goals_type_fields" CHECK (case when "goals"."type" = 'custom'
        then "goals"."target_cents" is not null and "goals"."emergency_months" is null
        else "goals"."target_cents" is null
          and "goals"."emergency_months" between 3 and 6 end),
	CONSTRAINT "goals_target_cents_range" CHECK ("goals"."target_cents" is null or "goals"."target_cents" between 1 and 99999999999),
	CONSTRAINT "goals_initial_saved_cents_range" CHECK ("goals"."initial_saved_cents" between 0 and 99999999999)
);
--> statement-breakpoint
ALTER TABLE "goals" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_user_id_id_unique" UNIQUE("user_id","id");--> statement-breakpoint
ALTER TABLE "budgets" ADD CONSTRAINT "budgets_user_id_profiles_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "budgets" ADD CONSTRAINT "budgets_category_fk" FOREIGN KEY ("user_id","category_id","category_kind") REFERENCES "public"."categories"("user_id","id","kind") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "goal_contributions" ADD CONSTRAINT "goal_contributions_goal_fk" FOREIGN KEY ("user_id","goal_id") REFERENCES "public"."goals"("user_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "goal_contributions" ADD CONSTRAINT "goal_contributions_transaction_fk" FOREIGN KEY ("user_id","transaction_id") REFERENCES "public"."transactions"("user_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "goals" ADD CONSTRAINT "goals_user_id_profiles_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "goals" ADD CONSTRAINT "goals_account_fk" FOREIGN KEY ("user_id","account_id") REFERENCES "public"."accounts"("user_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "goal_contributions_transaction_id_unique" ON "goal_contributions" USING btree ("transaction_id");--> statement-breakpoint
CREATE INDEX "goal_contributions_goal_id_date_idx" ON "goal_contributions" USING btree ("goal_id","date");--> statement-breakpoint
CREATE UNIQUE INDEX "goals_one_emergency_fund" ON "goals" USING btree ("user_id") WHERE "goals"."type" = 'emergency_fund';--> statement-breakpoint
CREATE POLICY "budgets_select_own" ON "budgets" AS PERMISSIVE FOR SELECT TO public USING ("budgets"."user_id" = nullif(current_setting('app.user_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "budgets_insert_own" ON "budgets" AS PERMISSIVE FOR INSERT TO public WITH CHECK ("budgets"."user_id" = nullif(current_setting('app.user_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "budgets_update_own" ON "budgets" AS PERMISSIVE FOR UPDATE TO public USING ("budgets"."user_id" = nullif(current_setting('app.user_id', true), '')::uuid) WITH CHECK ("budgets"."user_id" = nullif(current_setting('app.user_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "budgets_delete_own" ON "budgets" AS PERMISSIVE FOR DELETE TO public USING ("budgets"."user_id" = nullif(current_setting('app.user_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "goal_contributions_select_own" ON "goal_contributions" AS PERMISSIVE FOR SELECT TO public USING ("goal_contributions"."user_id" = nullif(current_setting('app.user_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "goal_contributions_insert_own" ON "goal_contributions" AS PERMISSIVE FOR INSERT TO public WITH CHECK ("goal_contributions"."user_id" = nullif(current_setting('app.user_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "goal_contributions_update_own" ON "goal_contributions" AS PERMISSIVE FOR UPDATE TO public USING ("goal_contributions"."user_id" = nullif(current_setting('app.user_id', true), '')::uuid) WITH CHECK ("goal_contributions"."user_id" = nullif(current_setting('app.user_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "goal_contributions_delete_own" ON "goal_contributions" AS PERMISSIVE FOR DELETE TO public USING ("goal_contributions"."user_id" = nullif(current_setting('app.user_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "goals_select_own" ON "goals" AS PERMISSIVE FOR SELECT TO public USING ("goals"."user_id" = nullif(current_setting('app.user_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "goals_insert_own" ON "goals" AS PERMISSIVE FOR INSERT TO public WITH CHECK ("goals"."user_id" = nullif(current_setting('app.user_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "goals_update_own" ON "goals" AS PERMISSIVE FOR UPDATE TO public USING ("goals"."user_id" = nullif(current_setting('app.user_id', true), '')::uuid) WITH CHECK ("goals"."user_id" = nullif(current_setting('app.user_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "goals_delete_own" ON "goals" AS PERMISSIVE FOR DELETE TO public USING ("goals"."user_id" = nullif(current_setting('app.user_id', true), '')::uuid);