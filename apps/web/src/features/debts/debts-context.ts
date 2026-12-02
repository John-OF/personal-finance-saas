import { useOutletContext } from 'react-router'
import type { FinanceData } from '../finances/use-finance-data'
import type { DebtsData } from './use-debts-data'

/** What DebtsLayout loads for its pages. */
export interface DebtsState extends DebtsData {
  /** Accounts and categories: payments come out of an account, collections go into one. */
  finance: FinanceData
  /** Loads debts, loans, people and the accounts' balances again. */
  reload: () => void
  /** In the user's time zone. */
  today: string
}

export const useDebts = () => useOutletContext<DebtsState>()

export const cardClass = 'flex flex-col gap-3 rounded-2xl border border-border bg-card p-4'
export const primaryButton =
  'h-11 rounded-xl bg-primary px-5 font-bold text-primary-foreground hover:opacity-90 disabled:opacity-50'
export const secondaryButton =
  'h-10 rounded-lg border border-border px-3 text-sm font-semibold hover:bg-muted disabled:opacity-50'
export const dangerButton =
  'h-10 rounded-lg px-3 text-sm font-semibold text-destructive hover:bg-muted disabled:opacity-50'
export const selectClass =
  'rounded border border-input bg-card px-3 py-2 text-base aria-invalid:border-destructive'
