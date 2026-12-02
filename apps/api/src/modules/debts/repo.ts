import {
  addPaymentPeriods,
  type Debt,
  type DebtAdjustment,
  type DebtAdjustmentInput,
  type DebtInput,
  type DebtPaymentInput,
  type DebtUpdate,
} from '@pf/shared'
import { and, asc, desc, eq, isNull, sql } from 'drizzle-orm'
import type { Db } from '../../db/client'
import { accounts, debtAdjustments, debts, transactions } from '../../db/schema'
import { ownsContact } from '../contacts/repo'
import { findOrCreateProfile } from '../profiles/repo'
import { linkedTransactions, toTransaction } from '../transactions/repo'

// Every query filters by the session user besides row-level security (plan §9.3). Subqueries use
// explicit names: in selected fields Drizzle leaves columns unqualified (see accounts/repo.ts).

/** Aggregates over the debt's live payments. */
const overPayments = (expression: string) =>
  sql.raw(`(select ${expression} from transactions t
    where t.user_id = debts.user_id and t.debt_id = debts.id
      and t.kind = 'debt_payment' and t.deleted_at is null)`)

const debtColumns = {
  id: debts.id,
  name: debts.name,
  type: debts.type,
  contactId: debts.contactId,
  openingBalanceCents: debts.openingBalanceCents,
  openingDate: debts.openingDate,
  annualRateBp: debts.annualRateBp,
  installmentCents: debts.installmentCents,
  paymentFrequency: debts.paymentFrequency,
  nextPaymentDate: debts.nextPaymentDate,
  note: debts.note,
  archivedAt: debts.archivedAt,
  paidPrincipalCents:
    sql<number>`coalesce(${overPayments('sum(t.amount_cents - t.interest_cents)')}, 0)`.mapWith(
      Number,
    ),
  paidInterestCents: sql<number>`coalesce(${overPayments('sum(t.interest_cents)')}, 0)`.mapWith(
    Number,
  ),
  paymentCount: sql<number>`${overPayments('count(*)')}`.mapWith(Number),
  lastPaymentDate: sql<string | null>`${overPayments('max(t.date)::text')}`,
  adjustmentsCents: sql<number>`coalesce((select sum(a.amount_cents) from ${debtAdjustments} a
    where a.user_id = debts.user_id and a.debt_id = debts.id), 0)`.mapWith(Number),
  disbursementAccountId: sql<string | null>`(select t.account_id from ${transactions} t
    where t.user_id = debts.user_id and t.debt_id = debts.id and t.kind = 'debt_disbursement')`,
}

type DebtRow = Omit<Debt, 'archived' | 'balanceCents'> & { archivedAt: Date | null }

/** Balance = opening balance + adjustments − what the payments took off (plan §7.5). */
function toDebt({ archivedAt, ...row }: DebtRow): Debt {
  return {
    ...row,
    archived: archivedAt !== null,
    balanceCents: row.openingBalanceCents + row.adjustmentsCents - row.paidPrincipalCents,
  }
}

/** Not archived first, then in the order they were created. */
export async function listDebts(db: Db, userId: string) {
  const rows = await db
    .select(debtColumns)
    .from(debts)
    .where(eq(debts.userId, userId))
    .orderBy(sql`${debts.archivedAt} is not null`, asc(debts.createdAt))
  return rows.map(toDebt)
}

/** The debt with its figures, or null when it does not exist or belongs to someone else. */
export async function findDebt(db: Db, userId: string, debtId: string) {
  const [row] = await db
    .select(debtColumns)
    .from(debts)
    .where(and(eq(debts.userId, userId), eq(debts.id, debtId)))
  return row ? toDebt(row) : null
}

async function ownsAccount(db: Db, userId: string, accountId: string) {
  const [row] = await db
    .select({ id: accounts.id })
    .from(accounts)
    .where(and(eq(accounts.userId, userId), eq(accounts.id, accountId)))
  return row !== undefined
}

/**
 * Field errors for a contact or an account that are not the user's; null when they all are. The
 * foreign keys would reject them too, but without saying which.
 */
export async function debtReferenceErrors(
  db: Db,
  userId: string,
  { contactId, disbursementAccountId }: Pick<DebtUpdate, 'contactId' | 'disbursementAccountId'>,
) {
  const errors: Record<string, string[]> = {}
  if (contactId && !(await ownsContact(db, userId, contactId))) {
    errors.contactId = ['Elige una de las personas de tu lista.']
  }
  if (disbursementAccountId && !(await ownsAccount(db, userId, disbursementAccountId))) {
    errors.disbursementAccountId = ['Elige una de tus cuentas.']
  }
  return Object.keys(errors).length > 0 ? errors : null
}

/**
 * Keeps the money borrowed in step with the debt: one debt_disbursement into `accountId` for the
 * opening balance on the opening date. `undefined` leaves the account as it is (and updates the
 * amount and date of an existing one); null removes it.
 */
async function syncDisbursement(
  db: Db,
  userId: string,
  debt: { id: string; openingBalanceCents: number; openingDate: string },
  accountId: string | null | undefined,
) {
  const linked = and(
    eq(transactions.userId, userId),
    eq(transactions.debtId, debt.id),
    eq(transactions.kind, 'debt_disbursement'),
  )
  if (accountId === null) {
    await db.delete(transactions).where(linked)
    return
  }
  const fields = { amountCents: debt.openingBalanceCents, date: debt.openingDate }
  const updated = await db
    .update(transactions)
    .set({ ...fields, ...(accountId !== undefined && { accountId }) })
    .where(linked)
    .returning({ id: transactions.id })
  if (updated.length > 0 || accountId === undefined) return
  await db.insert(transactions).values({
    userId,
    kind: 'debt_disbursement',
    ...fields,
    accountId,
    debtId: debt.id,
  })
}

export async function createDebt(
  db: Db,
  userId: string,
  { disbursementAccountId, ...input }: DebtInput,
) {
  await findOrCreateProfile(db, userId)
  const [row] = await db
    .insert(debts)
    .values({ ...input, userId })
    .returning({
      id: debts.id,
      openingBalanceCents: debts.openingBalanceCents,
      openingDate: debts.openingDate,
    })
  if (!row) throw new Error('debt not created')
  if (disbursementAccountId) await syncDisbursement(db, userId, row, disbursementAccountId)
  const debt = await findDebt(db, userId, row.id)
  if (!debt) throw new Error('debt not created')
  return debt
}

export async function updateDebt(
  db: Db,
  userId: string,
  debtId: string,
  { archived, disbursementAccountId, ...fields }: DebtUpdate,
) {
  const [row] = await db
    .update(debts)
    .set({
      ...fields,
      ...(archived !== undefined && {
        archivedAt: archived ? sql`coalesce(${debts.archivedAt}, now())` : null,
      }),
      // Also when only the disbursement's account changes, which leaves nothing else to set.
      updatedAt: sql`now()`,
    })
    .where(and(eq(debts.userId, userId), eq(debts.id, debtId)))
    .returning({
      id: debts.id,
      openingBalanceCents: debts.openingBalanceCents,
      openingDate: debts.openingDate,
    })
  if (!row) return null
  await syncDisbursement(db, userId, row, disbursementAccountId)
  return findDebt(db, userId, row.id)
}

/** Deletes the debt with its payments and adjustments (their foreign keys cascade). */
export async function deleteDebt(db: Db, userId: string, debtId: string) {
  const deleted = await db
    .delete(debts)
    .where(and(eq(debts.userId, userId), eq(debts.id, debtId)))
    .returning({ id: debts.id })
  return deleted.length > 0
}

export async function listAdjustments(db: Db, userId: string, debtId: string) {
  const rows: DebtAdjustment[] = await db
    .select({
      id: debtAdjustments.id,
      date: debtAdjustments.date,
      amountCents: debtAdjustments.amountCents,
      reason: debtAdjustments.reason,
    })
    .from(debtAdjustments)
    .where(and(eq(debtAdjustments.userId, userId), eq(debtAdjustments.debtId, debtId)))
    .orderBy(desc(debtAdjustments.date), desc(debtAdjustments.createdAt))
  return rows
}

export async function debtDetail(db: Db, userId: string, debtId: string) {
  const debt = await findDebt(db, userId, debtId)
  if (!debt) return null
  return {
    debt,
    payments: await linkedTransactions(db, userId, { debtId }, 'debt_payment'),
    adjustments: await listAdjustments(db, userId, debtId),
  }
}

/**
 * Field errors for a payment: an account that is not the user's, or more principal than is owed
 * (counting what `editedId`, the payment being edited, already took off).
 */
export async function paymentErrors(
  db: Db,
  userId: string,
  debt: Debt,
  input: DebtPaymentInput,
  editedId?: string,
) {
  if (!(await ownsAccount(db, userId, input.accountId))) {
    return { accountId: ['Elige una de tus cuentas.'] }
  }
  let owed = debt.balanceCents
  if (editedId) {
    const [edited] = await db
      .select({ amountCents: transactions.amountCents, interestCents: transactions.interestCents })
      .from(transactions)
      .where(payment(userId, debt.id, editedId))
    if (edited) owed += edited.amountCents - (edited.interestCents ?? 0)
  }
  if (input.amountCents - input.interestCents > owed) {
    return { amountCents: ['Eso es más de lo que queda por pagar. Revisa el monto o el interés.'] }
  }
  return null
}

const payment = (userId: string, debtId: string, transactionId: string) =>
  and(
    eq(transactions.userId, userId),
    eq(transactions.id, transactionId),
    eq(transactions.debtId, debtId),
    eq(transactions.kind, 'debt_payment'),
    isNull(transactions.deletedAt),
  )

const paymentColumns = (input: DebtPaymentInput) => ({
  date: input.date,
  amountCents: input.amountCents,
  interestCents: input.interestCents,
  accountId: input.accountId,
  note: input.note ?? '',
})

/** Moves the next payment date one period forward, when asked to and there is one. */
async function advanceNextPayment(db: Db, userId: string, debt: Debt, input: DebtPaymentInput) {
  if (!input.advanceNextPayment || !debt.nextPaymentDate) return
  await db
    .update(debts)
    .set({ nextPaymentDate: addPaymentPeriods(debt.nextPaymentDate, debt.paymentFrequency, 1) })
    .where(and(eq(debts.userId, userId), eq(debts.id, debt.id)))
}

export async function createPayment(db: Db, userId: string, debt: Debt, input: DebtPaymentInput) {
  const [row] = await db
    .insert(transactions)
    .values({ ...paymentColumns(input), userId, kind: 'debt_payment', debtId: debt.id })
    .returning()
  if (!row) throw new Error('payment not created')
  await advanceNextPayment(db, userId, debt, input)
  return toTransaction(row, debt.name)
}

export async function updatePayment(
  db: Db,
  userId: string,
  debt: Debt,
  transactionId: string,
  input: DebtPaymentInput,
) {
  const [row] = await db
    .update(transactions)
    .set(paymentColumns(input))
    .where(payment(userId, debt.id, transactionId))
    .returning()
  if (!row) return null
  await advanceNextPayment(db, userId, debt, input)
  return toTransaction(row, debt.name)
}

export async function createAdjustment(
  db: Db,
  userId: string,
  debtId: string,
  input: DebtAdjustmentInput,
) {
  const [row] = await db
    .insert(debtAdjustments)
    .values({ ...input, userId, debtId })
    .returning({
      id: debtAdjustments.id,
      date: debtAdjustments.date,
      amountCents: debtAdjustments.amountCents,
      reason: debtAdjustments.reason,
    })
  if (!row) throw new Error('adjustment not created')
  return row
}

export async function deleteAdjustment(
  db: Db,
  userId: string,
  debtId: string,
  adjustmentId: string,
) {
  const deleted = await db
    .delete(debtAdjustments)
    .where(
      and(
        eq(debtAdjustments.userId, userId),
        eq(debtAdjustments.debtId, debtId),
        eq(debtAdjustments.id, adjustmentId),
      ),
    )
    .returning({ id: debtAdjustments.id })
  return deleted.length > 0
}
