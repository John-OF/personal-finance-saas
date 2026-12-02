import { monthRange, type BudgetInput, type BudgetsResponse } from '@pf/shared'
import { and, asc, between, desc, eq, isNull, lt, lte, sql } from 'drizzle-orm'
import type { Db } from '../../db/client'
import { budgets, categories, transactions } from '../../db/schema'
import { findOrCreateProfile } from '../profiles/repo'

// Every query filters by the session user besides row-level security (plan §9.3).

/**
 * The budgets in force in a month (plan §3.10): for each category, the latest row that started
 * on or before it, unless that row removed the budget. With the month's spending, by category.
 */
export async function listBudgets(db: Db, userId: string, month: string): Promise<BudgetsResponse> {
  const versions = await db
    .selectDistinctOn([budgets.categoryId], {
      categoryId: budgets.categoryId,
      amountCents: budgets.amountCents,
      startMonth: budgets.startMonth,
    })
    .from(budgets)
    .where(and(eq(budgets.userId, userId), lte(budgets.startMonth, month)))
    .orderBy(budgets.categoryId, desc(budgets.startMonth))

  const { from, to } = monthRange(month)
  const spending = await db
    .select({
      categoryId: transactions.categoryId,
      spentCents: sql<number>`sum(${transactions.amountCents})`.mapWith(Number),
    })
    .from(transactions)
    .where(
      and(
        eq(transactions.userId, userId),
        eq(transactions.kind, 'expense'),
        isNull(transactions.deletedAt),
        between(transactions.date, from, to),
      ),
    )
    .groupBy(transactions.categoryId)
  const spent = new Map(spending.map(({ categoryId, spentCents }) => [categoryId, spentCents]))

  const names = await db
    .select({ id: categories.id, name: categories.name })
    .from(categories)
    .where(and(eq(categories.userId, userId), eq(categories.kind, 'expense')))
    .orderBy(asc(sql`lower(${categories.name})`))
  const order = new Map(names.map(({ id }, index) => [id, index]))

  const inForce = versions.flatMap(({ categoryId, amountCents, startMonth }) =>
    amountCents === null
      ? []
      : [{ categoryId, amountCents, startMonth, spentCents: spent.get(categoryId) ?? 0 }],
  )
  inForce.sort((a, b) => (order.get(a.categoryId) ?? 0) - (order.get(b.categoryId) ?? 0))
  const budgeted = new Set(inForce.map(({ categoryId }) => categoryId))
  const unbudgeted = spending
    .flatMap(({ categoryId, spentCents }) =>
      categoryId && !budgeted.has(categoryId) ? [{ categoryId, spentCents }] : [],
    )
    .sort((a, b) => b.spentCents - a.spentCents)
  return { month, budgets: inForce, unbudgeted }
}

/** Whether the category is one of the user's expense categories. */
export async function ownsExpenseCategory(db: Db, userId: string, categoryId: string) {
  const [row] = await db
    .select({ id: categories.id })
    .from(categories)
    .where(
      and(
        eq(categories.userId, userId),
        eq(categories.id, categoryId),
        eq(categories.kind, 'expense'),
      ),
    )
  return row !== undefined
}

/**
 * Sets the category's budget from `month` on (null removes it). Months before keep theirs, and a
 * later change still applies from its own month. When the amount is the one the month already
 * inherits, no row is kept for it.
 */
export async function setBudget(
  db: Db,
  userId: string,
  categoryId: string,
  { month, amountCents }: BudgetInput,
) {
  await findOrCreateProfile(db, userId)
  const category = and(eq(budgets.userId, userId), eq(budgets.categoryId, categoryId))
  const [previous] = await db
    .select({ amountCents: budgets.amountCents })
    .from(budgets)
    .where(and(category, lt(budgets.startMonth, month)))
    .orderBy(desc(budgets.startMonth))
    .limit(1)
  if ((previous?.amountCents ?? null) === amountCents) {
    await db.delete(budgets).where(and(category, eq(budgets.startMonth, month)))
  } else {
    await db
      .insert(budgets)
      .values({ userId, categoryId, startMonth: month, amountCents })
      .onConflictDoUpdate({
        target: [budgets.userId, budgets.categoryId, budgets.startMonth],
        set: { amountCents, updatedAt: sql`now()` },
      })
  }
  return listBudgets(db, userId, month)
}
