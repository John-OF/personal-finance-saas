import { budgetCrossing, budgetUsedBp, monthOf, type Transaction } from '@pf/shared'
import { budgetsApi } from './api'

/**
 * The warning a saved expense brings when it takes its category past 80 % or 100 % of the month's
 * budget (plan §3.10), or null. `previous` is the expense as it was before an edit, whose amount
 * was already counted if it was in the same category and month.
 */
export async function budgetAlert(
  saved: Transaction,
  previous: Transaction | undefined,
  categoryName: string,
  money: (cents: number) => string,
): Promise<string | null> {
  if (saved.kind !== 'expense' || !saved.categoryId) return null
  const month = monthOf(saved.date)
  const { budgets } = await budgetsApi.budgets(month)
  const budget = budgets.find(({ categoryId }) => categoryId === saved.categoryId)
  if (!budget) return null
  const after = budget.spentCents
  const counted =
    previous?.kind === 'expense' &&
    previous.categoryId === saved.categoryId &&
    monthOf(previous.date) === month
      ? previous.amountCents
      : 0
  const crossing = budgetCrossing(after - saved.amountCents + counted, after, budget.amountCents)
  if (crossing === 'over') {
    return after > budget.amountCents
      ? `${categoryName}: te pasaste del presupuesto por ${money(after - budget.amountCents)}.`
      : `${categoryName}: llegaste al tope del presupuesto (${money(budget.amountCents)}).`
  }
  if (crossing === 'warning') {
    const percent = Math.floor(budgetUsedBp(after, budget.amountCents) / 100)
    return `${categoryName}: vas en el ${percent} % del presupuesto; te quedan ${money(budget.amountCents - after)}.`
  }
  return null
}
