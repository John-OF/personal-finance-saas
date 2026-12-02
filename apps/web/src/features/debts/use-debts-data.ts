import {
  debtStatus,
  loanStatus,
  type Contact,
  type Debt,
  type Loan,
  type OutstandingCents,
} from '@pf/shared'
import { useCallback } from 'react'
import { useMe } from '../../app/me-context'
import { moduleEnabled } from '../../lib/modules'
import { useLoad } from '../../lib/use-load'
import { debtsApi } from './api'

export interface DebtsData {
  /** Not archived first. */
  debts: Debt[]
  /** Newest first. */
  loans: Loan[]
  /** By name. */
  contacts: Contact[]
}

/** Debts, loans and the people they are with, which the module's pages need together. */
export function useDebtsData() {
  const load = useCallback(async (): Promise<DebtsData> => {
    const [{ debts }, { loans }, { contacts }] = await Promise.all([
      debtsApi.debts(),
      debtsApi.loans(),
      debtsApi.contacts(),
    ])
    return { debts, loans, contacts }
  }, [])
  return useLoad(load)
}

/** What is still owed either way: active debts, and loans neither collected nor written off. */
export function outstanding(debts: readonly Debt[], loans: readonly Loan[]): OutstandingCents {
  return {
    owedCents: debts
      .filter((debt) => debtStatus(debt.balanceCents, debt.archived) === 'active')
      .reduce((sum, { balanceCents }) => sum + balanceCents, 0),
    owedToUserCents: loans
      .filter((loan) => loanStatus(loan.balanceCents, loan.writtenOff) === 'active')
      .reduce((sum, { balanceCents }) => sum + balanceCents, 0),
  }
}

const NOTHING_OUTSTANDING: OutstandingCents = { owedCents: 0, owedToUserCents: 0 }

/**
 * Debts and loans for the net worth (plan §3.11) when the user has the module: undefined while
 * they load (or if they fail, so the accounts still show), zero without the module.
 */
export function useOutstanding() {
  const { enabledModules } = useMe().me.profile
  const enabled = moduleEnabled(enabledModules, 'debts')
  const load = useCallback(async () => {
    if (!enabled) return NOTHING_OUTSTANDING
    const [{ debts }, { loans }] = await Promise.all([debtsApi.debts(), debtsApi.loans()])
    return outstanding(debts, loans)
  }, [enabled])
  return { enabled, outstanding: useLoad(load).data }
}
