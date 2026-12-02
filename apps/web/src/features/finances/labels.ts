import type {
  Account,
  AccountType,
  Category,
  CategoryKind,
  EverydayTransactionKind,
  Transaction,
  TransactionKind,
} from '@pf/shared'
import {
  Banknote,
  CreditCard,
  Landmark,
  PiggyBank,
  Smartphone,
  Wallet,
  type LucideIcon,
} from 'lucide-react'

export const ACCOUNT_TYPE_LABELS: Record<AccountType, string> = {
  cash: 'Efectivo',
  bank: 'Banco',
  card: 'Tarjeta de crédito',
  wallet: 'Billetera digital',
  savings: 'Ahorro',
  other: 'Otra',
}

/** Until accounts get icons of their own (plan §11), the type gives one. */
export const ACCOUNT_TYPE_ICONS: Record<AccountType, LucideIcon> = {
  cash: Banknote,
  bank: Landmark,
  card: CreditCard,
  wallet: Smartphone,
  savings: PiggyBank,
  other: Wallet,
}

/** The quick entry's switch, in the prototype's words. */
export const KIND_LABELS: Record<EverydayTransactionKind, string> = {
  expense: 'Salió',
  income: 'Entró',
  transfer: 'Entre cuentas',
}

export const KIND_NOUNS: Record<TransactionKind, string> = {
  expense: 'gasto',
  income: 'ingreso',
  transfer: 'transferencia',
  debt_disbursement: 'préstamo recibido',
  debt_payment: 'pago de deuda',
  loan_disbursement: 'préstamo hecho',
  loan_collection: 'cobro de préstamo',
}

/** For the filter of the list of transactions. */
export const KIND_FILTER_LABELS: Record<TransactionKind, string> = {
  expense: 'Gastos',
  income: 'Ingresos',
  transfer: 'Entre cuentas',
  debt_disbursement: 'Préstamos recibidos',
  debt_payment: 'Pagos de deudas',
  loan_disbursement: 'Dinero prestado',
  loan_collection: 'Cobros de préstamos',
}

/** The page of the debt, loan or goal a transaction belongs to, or null. */
export function linkPath({ debtId, loanId, goalId }: Transaction) {
  if (debtId) return `/debts/${debtId}`
  if (loanId) return `/debts/loans/${loanId}`
  if (goalId) return `/savings/goals/${goalId}`
  return null
}

/** The words of the link to that page. */
export function linkName({ debtId, loanId }: Transaction) {
  if (debtId) return 'Ver la deuda'
  if (loanId) return 'Ver el préstamo'
  return 'Ver la meta'
}

export const CATEGORY_KIND_LABELS: Record<CategoryKind, string> = {
  expense: 'Gastos',
  income: 'Ingresos',
}

/**
 * What the row is about: its category, where the money moved (and for which goal), or the debt or
 * person it went to or came from.
 */
export function transactionTitle(
  transaction: Transaction,
  accounts: Map<string, Account>,
  categories: Map<string, Category>,
) {
  const label = transaction.linkLabel ?? '?'
  switch (transaction.kind) {
    case 'transfer': {
      const from = accounts.get(transaction.accountId)?.name ?? '?'
      const to = accounts.get(transaction.toAccountId ?? '')?.name ?? '?'
      return transaction.goalId ? `${from} → ${to} · ${label}` : `${from} → ${to}`
    }
    case 'debt_disbursement':
      return `Préstamo recibido · ${label}`
    case 'debt_payment':
      return `Pago · ${label}`
    case 'loan_disbursement':
      return `Le prestaste a ${label}`
    case 'loan_collection':
      return `${label} te devolvió`
    default:
      return categories.get(transaction.categoryId ?? '')?.name ?? 'Sin categoría'
  }
}
