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

export {
  cardClass,
  dangerButton,
  primaryButton,
  secondaryButton,
  selectClass,
} from '../../components/ui/styles'
