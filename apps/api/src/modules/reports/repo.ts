import { monthRange, type MonthSummary, type TransactionKind } from '@pf/shared'
import { and, asc, between, desc, eq, inArray, isNull, sql } from 'drizzle-orm'
import type { Db } from '../../db/client'
import { transactions } from '../../db/schema'

// Every query filters by the session user besides row-level security (plan §9.3).

/**
 * Income and expenses of a month, by category and by day, added up in the database. Of debt
 * payments and loan collections only the interest is an expense or income (plan §6.2); what the
 * payments took off the debts is reported apart, since it is money that went out too.
 */
export async function monthSummary(db: Db, userId: string, month: string): Promise<MonthSummary> {
  const { from, to } = monthRange(month)
  const inMonth = (kinds: TransactionKind[]) =>
    and(
      eq(transactions.userId, userId),
      isNull(transactions.deletedAt),
      inArray(transactions.kind, kinds),
      between(transactions.date, from, to),
    )
  const total = sql<number>`sum(${transactions.amountCents})`.mapWith(Number)
  const sumWhere = (
    column: typeof transactions.amountCents | typeof transactions.interestCents,
    kind: string,
  ) =>
    sql<number>`coalesce(sum(${column}) filter (where ${transactions.kind} = ${kind}), 0)`.mapWith(
      Number,
    )

  const byCategory = await db
    .select({ categoryId: transactions.categoryId, kind: transactions.kind, totalCents: total })
    .from(transactions)
    .where(inMonth(['income', 'expense']))
    .groupBy(transactions.categoryId, transactions.kind)
    .orderBy(desc(total))
  const days = await db
    .select({
      date: transactions.date,
      incomeCents:
        sql<number>`${sumWhere(transactions.amountCents, 'income')} + ${sumWhere(transactions.interestCents, 'loan_collection')}`.mapWith(
          Number,
        ),
      expenseCents:
        sql<number>`${sumWhere(transactions.amountCents, 'expense')} + ${sumWhere(transactions.interestCents, 'debt_payment')}`.mapWith(
          Number,
        ),
    })
    .from(transactions)
    .where(inMonth(['income', 'expense', 'debt_payment', 'loan_collection']))
    .groupBy(transactions.date)
    .orderBy(asc(transactions.date))
  const [debtsAndLoans] = await db
    .select({
      debtInterestCents: sumWhere(transactions.interestCents, 'debt_payment'),
      debtPaidCents: sumWhere(transactions.amountCents, 'debt_payment'),
      loanInterestCents: sumWhere(transactions.interestCents, 'loan_collection'),
    })
    .from(transactions)
    .where(inMonth(['debt_payment', 'loan_collection']))

  const categories: MonthSummary['categories'] = []
  for (const { categoryId, kind, totalCents } of byCategory) {
    // Income and expenses always have a category (transactions_kind_fields).
    if (categoryId && (kind === 'income' || kind === 'expense')) {
      categories.push({ categoryId, kind, totalCents })
    }
  }
  const sumOf = (kind: string) =>
    categories.filter((c) => c.kind === kind).reduce((sum, c) => sum + c.totalCents, 0)
  const debtInterestCents = debtsAndLoans?.debtInterestCents ?? 0
  const loanInterestCents = debtsAndLoans?.loanInterestCents ?? 0
  return {
    month,
    incomeCents: sumOf('income') + loanInterestCents,
    expenseCents: sumOf('expense') + debtInterestCents,
    debtInterestCents,
    debtPrincipalCents: (debtsAndLoans?.debtPaidCents ?? 0) - debtInterestCents,
    loanInterestCents,
    categories,
    // Days with only principal (a payment with no interest) add nothing to income or expenses.
    days: days.filter(({ incomeCents, expenseCents }) => incomeCents > 0 || expenseCents > 0),
  }
}
