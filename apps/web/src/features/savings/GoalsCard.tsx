import { useCallback } from 'react'
import { Link } from 'react-router'
import { cardClass } from '../../components/ui/styles'
import { useLoad } from '../../lib/use-load'
import { useMoney } from '../../lib/use-money'
import { savingsApi } from './api'
import { goalFigures, monthsText } from './figures'

/** Inicio: how the emergency fund and the open goals are doing (nothing until there is one). */
export function GoalsCard({ today }: { today: string }) {
  const { money, locale } = useMoney()
  const { data } = useLoad(useCallback(() => savingsApi.goals(), []))
  if (!data) return null
  const average = data.averageMonthlySpendingCents
  const goals = data.goals
    .map((goal) => ({ goal, figures: goalFigures(goal, average, today) }))
    .filter(({ figures }) => figures.status === 'active' || figures.status === 'achieved')
  if (goals.length === 0) return null

  return (
    <section className={cardClass}>
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="text-lg font-bold">Metas</h3>
        <Link to="/savings" className="text-sm font-semibold text-link hover:underline">
          Ver
        </Link>
      </div>
      <ul className="flex flex-col gap-3">
        {goals.slice(0, 4).map(({ goal, figures }) => {
          const progress = figures.targetCents
            ? Math.min(1, goal.savedCents / figures.targetCents)
            : 0
          return (
            <li key={goal.id}>
              <Link to={`/savings/goals/${goal.id}`} className="flex flex-col gap-1.5">
                <span className="flex items-baseline gap-3">
                  <span className="min-w-0 flex-1 truncate">{goal.name}</span>
                  <span className="text-sm text-muted-foreground tabular-nums">
                    {figures.monthsCovered !== null
                      ? `cubre ${monthsText(figures.monthsCovered, locale)}`
                      : figures.targetCents !== null &&
                        `${money(goal.savedCents)} de ${money(figures.targetCents)}`}
                  </span>
                </span>
                <span className="h-2 overflow-hidden rounded-full bg-muted" aria-hidden>
                  <span
                    className={`block h-full rounded-full ${figures.status === 'achieved' ? 'bg-success' : 'bg-accent'}`}
                    style={{ width: `${progress * 100}%` }}
                  />
                </span>
              </Link>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
