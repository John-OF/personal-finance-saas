import type { Loan, LoanCollectionInput, LoanInput, LoanUpdate } from '@pf/shared'
import { and, desc, eq, isNull, sql } from 'drizzle-orm'
import type { Db } from '../../db/client'
import { accounts, loans, transactions } from '../../db/schema'
import { findContact, ownsContact } from '../contacts/repo'
import { findOrCreateProfile } from '../profiles/repo'
import { linkedTransactions, toTransaction } from '../transactions/repo'

// Every query filters by the session user besides row-level security (plan §9.3). Subqueries use
// explicit names: in selected fields Drizzle leaves columns unqualified (see accounts/repo.ts).

/** Aggregates over the loan's live collections. */
const overCollections = (expression: string) =>
  sql.raw(`(select ${expression} from transactions t
    where t.user_id = loans.user_id and t.loan_id = loans.id
      and t.kind = 'loan_collection' and t.deleted_at is null)`)

const loanColumns = {
  id: loans.id,
  contactId: loans.contactId,
  amountCents: loans.amountCents,
  date: loans.date,
  expectedReturnDate: loans.expectedReturnDate,
  annualRateBp: loans.annualRateBp,
  installmentCents: loans.installmentCents,
  paymentFrequency: loans.paymentFrequency,
  note: loans.note,
  writtenOffAt: loans.writtenOffAt,
  collectedPrincipalCents:
    sql<number>`coalesce(${overCollections('sum(t.amount_cents - t.interest_cents)')}, 0)`.mapWith(
      Number,
    ),
  collectedInterestCents:
    sql<number>`coalesce(${overCollections('sum(t.interest_cents)')}, 0)`.mapWith(Number),
  collectionCount: sql<number>`${overCollections('count(*)')}`.mapWith(Number),
  lastCollectionDate: sql<string | null>`${overCollections('max(t.date)::text')}`,
  accountId: sql<string | null>`(select t.account_id from ${transactions} t
    where t.user_id = loans.user_id and t.loan_id = loans.id and t.kind = 'loan_disbursement')`,
}

type LoanRow = Omit<Loan, 'writtenOff' | 'balanceCents'> & { writtenOffAt: Date | null }

function toLoan({ writtenOffAt, ...row }: LoanRow): Loan {
  return {
    ...row,
    writtenOff: writtenOffAt !== null,
    balanceCents: row.amountCents - row.collectedPrincipalCents,
  }
}

/** Newest first. */
export async function listLoans(db: Db, userId: string) {
  const rows = await db
    .select(loanColumns)
    .from(loans)
    .where(eq(loans.userId, userId))
    .orderBy(desc(loans.date), desc(loans.createdAt))
  return rows.map(toLoan)
}

/** The loan with its figures, or null when it does not exist or belongs to someone else. */
export async function findLoan(db: Db, userId: string, loanId: string) {
  const [row] = await db
    .select(loanColumns)
    .from(loans)
    .where(and(eq(loans.userId, userId), eq(loans.id, loanId)))
  return row ? toLoan(row) : null
}

async function ownsAccount(db: Db, userId: string, accountId: string) {
  const [row] = await db
    .select({ id: accounts.id })
    .from(accounts)
    .where(and(eq(accounts.userId, userId), eq(accounts.id, accountId)))
  return row !== undefined
}

/** Field errors for a contact or an account that are not the user's; null when they all are. */
export async function loanReferenceErrors(
  db: Db,
  userId: string,
  { contactId, accountId }: Pick<LoanUpdate, 'contactId' | 'accountId'>,
) {
  const errors: Record<string, string[]> = {}
  if (contactId && !(await ownsContact(db, userId, contactId))) {
    errors.contactId = ['Elige una de las personas de tu lista.']
  }
  if (accountId && !(await ownsAccount(db, userId, accountId))) {
    errors.accountId = ['Elige una de tus cuentas.']
  }
  return Object.keys(errors).length > 0 ? errors : null
}

/**
 * Keeps the money lent in step with the loan: one loan_disbursement out of `accountId` for the
 * amount on the loan's date. `undefined` leaves the account as it is; null removes it.
 */
async function syncDisbursement(
  db: Db,
  userId: string,
  loan: { id: string; amountCents: number; date: string },
  accountId: string | null | undefined,
) {
  const linked = and(
    eq(transactions.userId, userId),
    eq(transactions.loanId, loan.id),
    eq(transactions.kind, 'loan_disbursement'),
  )
  if (accountId === null) {
    await db.delete(transactions).where(linked)
    return
  }
  const fields = { amountCents: loan.amountCents, date: loan.date }
  const updated = await db
    .update(transactions)
    .set({ ...fields, ...(accountId !== undefined && { accountId }) })
    .where(linked)
    .returning({ id: transactions.id })
  if (updated.length > 0 || accountId === undefined) return
  await db.insert(transactions).values({
    userId,
    kind: 'loan_disbursement',
    ...fields,
    accountId,
    loanId: loan.id,
  })
}

const returningSync = { id: loans.id, amountCents: loans.amountCents, date: loans.date }

export async function createLoan(db: Db, userId: string, { accountId, ...input }: LoanInput) {
  await findOrCreateProfile(db, userId)
  const [row] = await db
    .insert(loans)
    .values({ ...input, userId })
    .returning(returningSync)
  if (!row) throw new Error('loan not created')
  if (accountId) await syncDisbursement(db, userId, row, accountId)
  const loan = await findLoan(db, userId, row.id)
  if (!loan) throw new Error('loan not created')
  return loan
}

/**
 * 'invalid_dates' when only one of the dates changes and the return would come before the loan
 * (the schema checks them when both come together).
 */
export async function updateLoan(
  db: Db,
  userId: string,
  loanId: string,
  { writtenOff, accountId, ...fields }: LoanUpdate,
) {
  const current = await findLoan(db, userId, loanId)
  if (!current) return 'not_found'
  const date = fields.date ?? current.date
  const expectedReturnDate =
    fields.expectedReturnDate === undefined ? current.expectedReturnDate : fields.expectedReturnDate
  if (expectedReturnDate !== null && expectedReturnDate < date) return 'invalid_dates'

  const [row] = await db
    .update(loans)
    .set({
      ...fields,
      ...(writtenOff !== undefined && {
        writtenOffAt: writtenOff ? sql`coalesce(${loans.writtenOffAt}, now())` : null,
      }),
      // Also when only the disbursement's account changes, which leaves nothing else to set.
      updatedAt: sql`now()`,
    })
    .where(and(eq(loans.userId, userId), eq(loans.id, loanId)))
    .returning(returningSync)
  if (!row) return 'not_found'
  await syncDisbursement(db, userId, row, accountId)
  return (await findLoan(db, userId, loanId)) ?? 'not_found'
}

/** Deletes the loan with its collections (their foreign key cascades). */
export async function deleteLoan(db: Db, userId: string, loanId: string) {
  const deleted = await db
    .delete(loans)
    .where(and(eq(loans.userId, userId), eq(loans.id, loanId)))
    .returning({ id: loans.id })
  return deleted.length > 0
}

export async function loanDetail(db: Db, userId: string, loanId: string) {
  const loan = await findLoan(db, userId, loanId)
  if (!loan) return null
  return { loan, collections: await linkedTransactions(db, userId, { loanId }, 'loan_collection') }
}

const collection = (userId: string, loanId: string, transactionId: string) =>
  and(
    eq(transactions.userId, userId),
    eq(transactions.id, transactionId),
    eq(transactions.loanId, loanId),
    eq(transactions.kind, 'loan_collection'),
    isNull(transactions.deletedAt),
  )

/**
 * Field errors for a collection: an account that is not the user's, or more principal than is
 * still owed (counting what `editedId`, the collection being edited, already paid back).
 */
export async function collectionErrors(
  db: Db,
  userId: string,
  loan: Loan,
  input: LoanCollectionInput,
  editedId?: string,
) {
  if (!(await ownsAccount(db, userId, input.accountId))) {
    return { accountId: ['Elige una de tus cuentas.'] }
  }
  let owed = loan.balanceCents
  if (editedId) {
    const [edited] = await db
      .select({ amountCents: transactions.amountCents, interestCents: transactions.interestCents })
      .from(transactions)
      .where(collection(userId, loan.id, editedId))
    if (edited) owed += edited.amountCents - (edited.interestCents ?? 0)
  }
  if (input.amountCents - input.interestCents > owed) {
    return { amountCents: ['Eso es más de lo que te deben. Revisa el monto o el interés.'] }
  }
  return null
}

const collectionColumns = (input: LoanCollectionInput) => ({
  date: input.date,
  amountCents: input.amountCents,
  interestCents: input.interestCents,
  accountId: input.accountId,
  note: input.note ?? '',
})

async function borrowerName(db: Db, userId: string, loan: Loan) {
  return (await findContact(db, userId, loan.contactId))?.name ?? null
}

export async function createCollection(
  db: Db,
  userId: string,
  loan: Loan,
  input: LoanCollectionInput,
) {
  const [row] = await db
    .insert(transactions)
    .values({ ...collectionColumns(input), userId, kind: 'loan_collection', loanId: loan.id })
    .returning()
  if (!row) throw new Error('collection not created')
  return toTransaction(row, await borrowerName(db, userId, loan))
}

export async function updateCollection(
  db: Db,
  userId: string,
  loan: Loan,
  transactionId: string,
  input: LoanCollectionInput,
) {
  const [row] = await db
    .update(transactions)
    .set(collectionColumns(input))
    .where(collection(userId, loan.id, transactionId))
    .returning()
  return row ? toTransaction(row, await borrowerName(db, userId, loan)) : null
}
