import type { BudgetInput, BudgetsResponse } from '@pf/shared'
import { api } from '../../lib/api'

/** Typed calls to /api/v1/budgets (apps/api/src/modules/budgets). */
export const budgetsApi = {
  budgets: (month: string) =>
    api<BudgetsResponse>(`/budgets?${new URLSearchParams({ month }).toString()}`),
  /** Sets (or with null, removes) the category's budget from that month on. */
  setBudget: (categoryId: string, input: BudgetInput) =>
    api<BudgetsResponse>(`/budgets/${categoryId}`, { method: 'PUT', body: input }),
}
