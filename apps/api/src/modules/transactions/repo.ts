import {
  EVERYDAY_TRANSACTION_KINDS,
  isDateKey,
  TRANSACTIONS_PAGE_SIZE,
  type Transaction,
  type TransactionInput,
  type TransactionsQuery,
  type TransactionsResponse,
} from '@pf/shared'
import {
  and,
  desc,
  eq,
  gte,
  ilike,
  inArray,
  isNotNull,
  isNull,
  lte,
  notInArray,
  or,
  sql,
} from 'drizzle-orm'
import type { Db } from '../../db/client'
import {
  accounts,
  categories,
  contacts,
  debts,
  goalContributions,
  goals,
  loans,
  transactions,
} from '../../db/schema'
import { isUuid } from '../../lib/ids'

// Every query filters by the session user besides row-level security (plan §9.3).

type TransactionRow = typeof transactions.$inferSelect

/**
 * The name of the debt, of the person a loan was lent to, or of the goal a contribution moved
 * money for. Explicit names: in selected fields Drizzle leaves columns unqualified (see
 * accounts/repo.ts).
 */
const linkLabel = sql<string | null>`coalesce(
  (select d.name from ${debts} d where d.user_id = transactions.user_id and d.id = transactions.debt_id),
  (select c.name from ${loans} l join ${contacts} c on c.user_id = l.user_id and c.id = l.contact_id
    where l.user_id = transactions.user_id and l.id = transactions.loan_id),
  (select g.name from ${goalContributions} gc join ${goals} g on g.user_id = gc.user_id and g.id = gc.goal_id
    where gc.user_id = transactions.user_id and gc.transaction_id = transactions.id)
)`

/** The goal whose contribution made the transfer, if one did. */
const linkGoalId = sql<string | null>`(select gc.goal_id from ${goalContributions} gc
  where gc.user_id = transactions.user_id and gc.transaction_id = transactions.id)`

/** A transfer a goal's contribution made is changed from the goal. */
const notFromGoal = sql`not exists (select 1 from ${goalContributions} gc
  where gc.user_id = transactions.user_id and gc.transaction_id = transactions.id)`

/** The columns to select for a transaction: the row and what it is linked to. */
export const transactionSelection = { row: transactions, label: linkLabel, goalId: linkGoalId }

export function toTransaction(
  row: TransactionRow,
  label: string | null = null,
  goalId: string | null = null,
): Transaction {
  return {
    id: row.id,
    kind: row.kind,
    date: row.date,
    amountCents: row.amountCents,
    accountId: row.accountId,
    toAccountId: row.toAccountId,
    categoryId: row.categoryId,
    note: row.note,
    debtId: row.debtId,
    loanId: row.loanId,
    interestCents: row.interestCents ?? 0,
    goalId,
    linkLabel: label,
  }
}

/** The transaction with its link label, deleted or not; null when it is not the user's. */
export async function findTransaction(db: Db, userId: string, transactionId: string) {
  const [found] = await db
    .select(transactionSelection)
    .from(transactions)
    .where(and(eq(transactions.userId, userId), eq(transactions.id, transactionId)))
  return found
    ? {
        transaction: toTransaction(found.row, found.label, found.goalId),
        deleted: found.row.deletedAt !== null,
      }
    : null
}

/** Transactions of a debt or a loan that are not deleted, newest first. */
export async function linkedTransactions(
  db: Db,
  userId: string,
  link: { debtId: string } | { loanId: string },
  kind: 'debt_payment' | 'loan_collection',
) {
  const rows = await db
    .select({ row: transactions, label: linkLabel })
    .from(transactions)
    .where(
      and(
        eq(transactions.userId, userId),
        'debtId' in link
          ? eq(transactions.debtId, link.debtId)
          : eq(transactions.loanId, link.loanId),
        eq(transactions.kind, kind),
        isNull(transactions.deletedAt),
      ),
    )
    .orderBy(desc(transactions.date), desc(transactions.createdAt), desc(transactions.id))
  return rows.map(({ row, label }) => toTransaction(row, label))
}

/** Only the quick entry's kinds can be edited from /transactions; the rest, from their debt or loan. */
const isEveryday = inArray(transactions.kind, [...EVERYDAY_TRANSACTION_KINDS])
/** The money borrowed or lent follows its debt or loan: it is changed or removed from there. */
const DISBURSEMENT_KINDS = ['debt_disbursement', 'loan_disbursement'] as const

/** The columns of a transaction, with the fields of the other kinds cleared. */
function columnsOf(input: TransactionInput) {
  const { note = '', ...fields } = input
  return fields.kind === 'transfer'
    ? { ...fields, note, categoryId: null }
    : { ...fields, note, toAccountId: null }
}

/**
 * Field errors for accounts or a category that are not the user's (or a category of another
 * kind); null when they all are. The foreign keys would reject them too, but without saying which.
 */
export async function referenceErrors(db: Db, userId: string, input: TransactionInput) {
  const accountIds = [input.accountId, ...(input.kind === 'transfer' ? [input.toAccountId] : [])]
  const owned = await db
    .select({ id: accounts.id })
    .from(accounts)
    .where(and(eq(accounts.userId, userId), inArray(accounts.id, accountIds)))
  const ownedIds = new Set(owned.map(({ id }) => id))
  const errors: Record<string, string[]> = {}
  if (!ownedIds.has(input.accountId)) errors.accountId = ['Elige una de tus cuentas.']
  if (input.kind === 'transfer') {
    if (!ownedIds.has(input.toAccountId)) errors.toAccountId = ['Elige una de tus cuentas.']
  } else {
    const [category] = await db
      .select({ id: categories.id })
      .from(categories)
      .where(
        and(
          eq(categories.userId, userId),
          eq(categories.id, input.categoryId),
          eq(categories.kind, input.kind),
        ),
      )
    if (!category) errors.categoryId = ['Elige una de tus categorías.']
  }
  return Object.keys(errors).length > 0 ? errors : null
}

/**
 * Pages go newest first: by date, then by when they were recorded, then by id. The cursor carries
 * the last row's three values; created_at travels as Postgres prints it, keeping its microseconds.
 */
interface Cursor {
  date: string
  createdAt: string
  id: string
}

const CREATED_AT_TEXT = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(\.\d{1,6})?[+-]\d{2}(:\d{2})?$/

const encodeCursor = ({ date, createdAt, id }: Cursor) => btoa(`${date}|${createdAt}|${id}`)

/** Null for anything that is not a cursor this API gave out. */
export function decodeCursor(cursor: string): Cursor | null {
  let text: string
  try {
    text = atob(cursor)
  } catch {
    return null
  }
  const [date, createdAt, id, ...rest] = text.split('|')
  if (
    rest.length > 0 ||
    !isDateKey(date) ||
    !isUuid(id) ||
    !CREATED_AT_TEXT.test(createdAt ?? '')
  ) {
    return null
  }
  return { date, createdAt: createdAt ?? '', id }
}

/** `%` and `_` typed by the user are searched literally. */
const containsPattern = (text: string) => `%${text.replace(/[\\%_]/g, '\\$&')}%`

function filtersOf(db: Db, userId: string, query: TransactionsQuery) {
  const { from, to, kind, accountId, categoryId, q } = query
  const pattern = q ? containsPattern(q) : null
  return and(
    eq(transactions.userId, userId),
    isNull(transactions.deletedAt),
    from ? gte(transactions.date, from) : undefined,
    to ? lte(transactions.date, to) : undefined,
    kind ? eq(transactions.kind, kind) : undefined,
    accountId
      ? or(eq(transactions.accountId, accountId), eq(transactions.toAccountId, accountId))
      : undefined,
    categoryId ? eq(transactions.categoryId, categoryId) : undefined,
    pattern
      ? or(
          ilike(transactions.note, pattern),
          inArray(
            transactions.categoryId,
            db
              .select({ id: categories.id })
              .from(categories)
              .where(and(eq(categories.userId, userId), ilike(categories.name, pattern))),
          ),
          inArray(
            transactions.debtId,
            db
              .select({ id: debts.id })
              .from(debts)
              .where(and(eq(debts.userId, userId), ilike(debts.name, pattern))),
          ),
          inArray(
            transactions.loanId,
            db
              .select({ id: loans.id })
              .from(loans)
              .innerJoin(
                contacts,
                and(eq(contacts.userId, loans.userId), eq(contacts.id, loans.contactId)),
              )
              .where(and(eq(loans.userId, userId), ilike(contacts.name, pattern))),
          ),
        )
      : undefined,
  )
}

/** One page of the transactions the filters match; the first page also brings their totals. */
export async function listTransactions(
  db: Db,
  userId: string,
  query: TransactionsQuery,
  cursor: Cursor | null,
): Promise<TransactionsResponse> {
  const limit = query.limit ?? TRANSACTIONS_PAGE_SIZE
  const filters = filtersOf(db, userId, query)
  const rows = await db
    .select({
      ...transactionSelection,
      createdAtText: sql<string>`${transactions.createdAt}::text`,
    })
    .from(transactions)
    .where(
      and(
        filters,
        cursor
          ? sql`(${transactions.date}, ${transactions.createdAt}, ${transactions.id}) < (${cursor.date}::date, ${cursor.createdAt}::timestamptz, ${cursor.id}::uuid)`
          : undefined,
      ),
    )
    .orderBy(desc(transactions.date), desc(transactions.createdAt), desc(transactions.id))
    .limit(limit + 1)

  const page = rows.slice(0, limit)
  const last = page.at(-1)
  const nextCursor =
    rows.length > limit && last
      ? encodeCursor({ date: last.row.date, createdAt: last.createdAtText, id: last.row.id })
      : null

  let totals: TransactionsResponse['totals'] = null
  if (!cursor) {
    // Of a debt payment or a loan collection, only the interest is an expense or income.
    const sumOf = (kind: string, interestKind: string) =>
      sql<number>`coalesce(sum(${transactions.amountCents}) filter (where ${transactions.kind} = ${kind}), 0)
        + coalesce(sum(${transactions.interestCents}) filter (where ${transactions.kind} = ${interestKind}), 0)`.mapWith(
        Number,
      )
    const [row] = await db
      .select({
        count: sql<number>`count(*)`.mapWith(Number),
        incomeCents: sumOf('income', 'loan_collection'),
        expenseCents: sumOf('expense', 'debt_payment'),
      })
      .from(transactions)
      .where(filters)
    totals = row ?? { count: 0, incomeCents: 0, expenseCents: 0 }
  }

  return {
    transactions: page.map(({ row, label, goalId }) => toTransaction(row, label, goalId)),
    nextCursor,
    totals,
  }
}

export async function createTransaction(db: Db, userId: string, input: TransactionInput) {
  const [row] = await db
    .insert(transactions)
    .values({ ...columnsOf(input), userId })
    .returning()
  if (!row) throw new Error('transaction not created')
  return toTransaction(row)
}

/** Why a change was not made: no such transaction, or one of a debt, a loan or a goal. */
type Refusal = 'not_found' | 'linked'

/** Whether a live transaction exists; it is then 'linked', since the change matched nothing. */
async function refusal(db: Db, userId: string, transactionId: string): Promise<Refusal> {
  const found = await findTransaction(db, userId, transactionId)
  return found && !found.deleted ? 'linked' : 'not_found'
}

/**
 * Replaces every field of a transaction of the quick entry that has not been deleted. Those of
 * debts, loans and goals are edited from them ('linked').
 */
export async function updateTransaction(
  db: Db,
  userId: string,
  transactionId: string,
  input: TransactionInput,
): Promise<Transaction | Refusal> {
  const [row] = await db
    .update(transactions)
    .set(columnsOf(input))
    .where(
      and(
        eq(transactions.userId, userId),
        eq(transactions.id, transactionId),
        isNull(transactions.deletedAt),
        isEveryday,
        notFromGoal,
      ),
    )
    .returning()
  return row ? toTransaction(row) : refusal(db, userId, transactionId)
}

/**
 * Soft delete (plan §6.1), so that "Deshacer" can restore it. Payments and collections can go this
 * way; the money borrowed or lent is removed from its debt or loan, and a goal's transfer from
 * the goal ('linked').
 */
export async function deleteTransaction(
  db: Db,
  userId: string,
  transactionId: string,
): Promise<'deleted' | Refusal> {
  const rows = await db
    .update(transactions)
    .set({ deletedAt: sql`now()` })
    .where(
      and(
        eq(transactions.userId, userId),
        eq(transactions.id, transactionId),
        isNull(transactions.deletedAt),
        notInArray(transactions.kind, [...DISBURSEMENT_KINDS]),
        notFromGoal,
      ),
    )
    .returning({ id: transactions.id })
  return rows.length > 0 ? 'deleted' : refusal(db, userId, transactionId)
}

export async function restoreTransaction(db: Db, userId: string, transactionId: string) {
  const [row] = await db
    .update(transactions)
    .set({ deletedAt: null })
    .where(
      and(
        eq(transactions.userId, userId),
        eq(transactions.id, transactionId),
        isNotNull(transactions.deletedAt),
      ),
    )
    .returning({ id: transactions.id })
  return row ? ((await findTransaction(db, userId, row.id))?.transaction ?? null) : null
}
