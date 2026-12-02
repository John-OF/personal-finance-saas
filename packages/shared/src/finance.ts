import { FULL_PERCENT_BP } from './money'

/** Accounts, categories and transactions: the financial core (plan §3.2, §3.3, §6.2). */

export const ACCOUNT_TYPES = ['cash', 'bank', 'card', 'wallet', 'savings', 'other'] as const
export type AccountType = (typeof ACCOUNT_TYPES)[number]

export const CATEGORY_KINDS = ['income', 'expense'] as const
export type CategoryKind = (typeof CATEGORY_KINDS)[number]

/** What the quick entry records: the day to day (plan §3.3). */
export const EVERYDAY_TRANSACTION_KINDS = ['income', 'expense', 'transfer'] as const
export type EverydayTransactionKind = (typeof EVERYDAY_TRANSACTION_KINDS)[number]

/** Money that comes in from a debt or goes to it (plan §3.5). */
export const DEBT_TRANSACTION_KINDS = ['debt_disbursement', 'debt_payment'] as const
/** Money lent or paid back (plan §3.6). */
export const LOAN_TRANSACTION_KINDS = ['loan_disbursement', 'loan_collection'] as const

/**
 * Every kind of transaction (plan §6.2). Lending or borrowing is neither income nor expense: the
 * money only changes place, like a transfer. Only the interest of a payment counts: as an expense
 * when paying a debt, as income when a loan is paid back.
 */
export const TRANSACTION_KINDS = [
  ...EVERYDAY_TRANSACTION_KINDS,
  ...DEBT_TRANSACTION_KINDS,
  ...LOAN_TRANSACTION_KINDS,
] as const
export type TransactionKind = (typeof TRANSACTION_KINDS)[number]

/** Kinds whose amount may include interest (`interestCents`). */
export const INTEREST_TRANSACTION_KINDS = ['debt_payment', 'loan_collection'] as const

/** How each kind moves the balance of its account; a transfer also adds to `toAccountId`. */
export const BALANCE_SIGN: Record<TransactionKind, 1 | -1> = {
  income: 1,
  expense: -1,
  transfer: -1,
  debt_disbursement: 1,
  debt_payment: -1,
  loan_disbursement: -1,
  loan_collection: 1,
}

export const isEverydayKind = (kind: TransactionKind): kind is EverydayTransactionKind =>
  (EVERYDAY_TRANSACTION_KINDS as readonly string[]).includes(kind)

export const ACCOUNT_NAME_MAX_LENGTH = 40
export const CATEGORY_NAME_MAX_LENGTH = 40
export const TRANSACTION_NOTE_MAX_LENGTH = 120

/** What every user starts with: the prototype's expense categories and a few for income. */
export const DEFAULT_CATEGORIES: Record<CategoryKind, readonly string[]> = {
  expense: ['Comida', 'Transporte', 'Vivienda', 'Servicios', 'Salud', 'Educación', 'Ocio', 'Otros'],
  income: ['Sueldo', 'Ventas', 'Comisiones', 'Otros'],
}

interface NetWorthAccount {
  balanceCents: number
  includeInNetWorth: boolean
  archived: boolean
}

/** What is still owed, outside the accounts: debts and money lent (plan §3.5, §3.6). */
export interface OutstandingCents {
  /** What the user owes. */
  owedCents: number
  /** What others owe the user. */
  owedToUserCents: number
}

/**
 * What the open accounts counted in the net worth hold (plan §3.11), minus the debts and plus the
 * money lent. A card in debt has a negative balance, so it subtracts; cards are accounts, not
 * debts, so they are never counted twice. Archived accounts are left out: archiving means the
 * account is closed.
 */
export function netWorthCents(
  accounts: readonly NetWorthAccount[],
  outstanding: OutstandingCents = { owedCents: 0, owedToUserCents: 0 },
) {
  const inAccounts = accounts
    .filter(({ includeInNetWorth, archived }) => includeInNetWorth && !archived)
    .reduce((sum, { balanceCents }) => sum + balanceCents, 0)
  return inAccounts - outstanding.owedCents + outstanding.owedToUserCents
}

/**
 * The share of what came in that was not spent, in basis points (negative when spending more than
 * what came in); null without income, where a rate means nothing.
 */
export function savingsRateBp(incomeCents: number, expenseCents: number) {
  if (incomeCents <= 0) return null
  return Math.round(((incomeCents - expenseCents) * FULL_PERCENT_BP) / incomeCents)
}
