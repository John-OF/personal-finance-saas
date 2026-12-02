import { budgetStatus, budgetUsedBp } from '@pf/shared'
import { useCallback } from 'react'
import { Link } from 'react-router'
import { cardClass } from '../../components/ui/styles'
import { useLoad } from '../../lib/use-load'
import { useMoney } from '../../lib/use-money'
import { budgetsApi } from './api'

/**
 * Inicio: the month's budgets, naming the categories at 80 % or more (nothing until there is a
 * budget).
 */
export function BudgetsCard({
  month,
  categoryNames,
}: {
  month: string
  categoryNames: (id: string) => string
}) {
  const { money } = useMoney()
  const { data } = useLoad(useCallback(() => budgetsApi.budgets(month), [month]))
  if (!data || data.budgets.length === 0) return null
  const budgeted = data.budgets.reduce((sum, { amountCents }) => sum + amountCents, 0)
  const spent = data.budgets.reduce((sum, { spentCents }) => sum + spentCents, 0)
  const alerts = data.budgets
    .filter(({ spentCents, amountCents }) => budgetStatus(spentCents, amountCents) !== 'ok')
    .sort(
      (a, b) =>
        budgetUsedBp(b.spentCents, b.amountCents) - budgetUsedBp(a.spentCents, a.amountCents),
    )

  return (
    <section className={cardClass}>
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="text-lg font-bold">Presupuestos</h3>
        <Link to="/budgets" className="text-sm font-semibold text-link hover:underline">
          Ver
        </Link>
      </div>
      <p className="text-sm">
        Gastaste <b className="tabular-nums">{money(spent)}</b> de{' '}
        <span className="tabular-nums">{money(budgeted)}</span> presupuestados.
      </p>
      {alerts.length === 0 ? (
        <p className="text-sm text-success">Todas las categorías van por debajo del 80 %.</p>
      ) : (
        <ul className="flex flex-col">
          {alerts.map(({ categoryId, spentCents, amountCents }) => {
            const over = budgetStatus(spentCents, amountCents) === 'over'
            return (
              <li
                key={categoryId}
                className="flex items-baseline gap-3 border-t border-dashed border-border py-2 first:border-t-0"
              >
                <span className="min-w-0 flex-1 truncate">{categoryNames(categoryId)}</span>
                <span
                  className={`text-sm font-semibold tabular-nums ${over ? 'text-destructive' : 'text-warning'}`}
                >
                  {Math.floor(budgetUsedBp(spentCents, amountCents) / 100)} % · {money(spentCents)}{' '}
                  de {money(amountCents)}
                </span>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
