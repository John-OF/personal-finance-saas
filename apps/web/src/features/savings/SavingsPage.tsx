import { EMERGENCY_MONTHS_MAX, monthOf, savingsRateBp, type Goal } from '@pf/shared'
import { ChevronRight } from 'lucide-react'
import { useCallback, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { useMe } from '../../app/me-context'
import { LoadError } from '../../components/ui/load-error'
import { addButton, cardClass } from '../../components/ui/styles'
import { useToast } from '../../components/ui/toast-context'
import { monthLabel } from '../../lib/labels'
import { useLoad } from '../../lib/use-load'
import { useMoney } from '../../lib/use-money'
import { useToday } from '../../lib/use-today'
import { financeApi } from '../finances/api'
import { useFinanceData } from '../finances/use-finance-data'
import { savingsApi } from './api'
import { goalFigures, monthsText, newGoalInput } from './figures'
import { GoalForm, type GoalValues } from './GoalForm'

/** /savings: savings accounts, the emergency fund and goals (plan §3.8, §3.9). */
export function SavingsPage() {
  const { timezone } = useMe().me.profile
  const today = useToday(timezone)
  const finance = useFinanceData()
  const goals = useLoad(useCallback(() => savingsApi.goals(), []))
  const summary = useLoad(useCallback(() => financeApi.monthSummary(monthOf(today)), [today]))
  const { money, locale } = useMoney()
  const toast = useToast()
  const navigate = useNavigate()
  const [adding, setAdding] = useState<Goal['type'] | null>(null)

  const error = finance.error ?? goals.error
  if (error) {
    return (
      <LoadError
        message={error}
        onRetry={() => {
          finance.reload()
          goals.reload()
        }}
      />
    )
  }
  if (!finance.data || !goals.data) return <p className="text-muted-foreground">Cargando…</p>

  const { accounts } = finance.data
  const { averageMonthlySpendingCents: average, spendingMonths } = goals.data
  const savingsAccounts = accounts.filter(({ type, archived }) => type === 'savings' && !archived)
  const inSavings = savingsAccounts.reduce((sum, { balanceCents }) => sum + balanceCents, 0)
  const fund = goals.data.goals.find(({ type }) => type === 'emergency_fund')
  const custom = goals.data.goals.filter(({ type }) => type === 'custom')
  const withFigures = custom.map((goal) => ({ goal, figures: goalFigures(goal, average, today) }))
  const byStatus = (status: string) =>
    withFigures.filter(({ figures }) => figures.status === status)
  const rate = summary.data
    ? savingsRateBp(summary.data.incomeCents, summary.data.expenseCents)
    : null

  async function create(type: Goal['type'], values: GoalValues) {
    const goal = await savingsApi.createGoal(newGoalInput(type, values))
    setAdding(null)
    goals.reload()
    toast(`Meta creada: ${goal.name}`)
    void navigate(`/savings/goals/${goal.id}`)
  }

  const form = (type: Goal['type']) => (
    <GoalForm
      type={type}
      accounts={accounts}
      averageSpendingCents={average}
      today={today}
      submitLabel={type === 'emergency_fund' ? 'Crear el fondo' : 'Crear la meta'}
      onCancel={() => setAdding(null)}
      onSubmit={(values) => create(type, values)}
    />
  )

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-1">
        <h2 className="text-2xl">Ahorro</h2>
        {savingsAccounts.length > 0 && (
          <p className="text-right">
            <span className="block text-xs tracking-wide text-muted-foreground uppercase">
              En cuentas de ahorro
            </span>
            <span className="font-heading text-2xl font-bold tabular-nums">{money(inSavings)}</span>
          </p>
        )}
      </div>

      <section className={cardClass}>
        <h3 className="text-lg font-bold">Tus cuentas de ahorro</h3>
        {savingsAccounts.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Aún no tienes cuentas de tipo «Ahorro». Créala en{' '}
            <Link to="/accounts" className="font-semibold text-link underline">
              Cuentas
            </Link>{' '}
            y pasa dinero a ella con una transferencia o con los aportes de una meta.
          </p>
        ) : (
          <ul className="flex flex-col">
            {savingsAccounts.map(({ id, name, balanceCents }) => (
              <li
                key={id}
                className="flex justify-between gap-3 border-t border-dashed border-border py-2 first:border-t-0"
              >
                <span className="truncate">{name}</span>
                <span className="font-bold tabular-nums">{money(balanceCents)}</span>
              </li>
            ))}
          </ul>
        )}
        {rate !== null && (
          <p className="text-sm text-muted-foreground">
            En {monthLabel(today).toLowerCase()}{' '}
            {rate >= 0
              ? `guardas el ${Math.round(rate / 100)} % de lo que entra.`
              : `gastas un ${Math.round(-rate / 100)} % más de lo que entra.`}
          </p>
        )}
      </section>

      <section className={cardClass}>
        <div className="flex items-baseline justify-between gap-3">
          <h3 className="text-lg font-bold">Fondo de emergencia</h3>
          <span className="text-xs text-muted-foreground">De 3 a 6 meses de gasto</span>
        </div>
        {fund ? (
          <EmergencyFund
            goal={fund}
            average={average}
            spendingMonths={spendingMonths}
            today={today}
            locale={locale}
          />
        ) : adding === 'emergency_fund' ? (
          form('emergency_fund')
        ) : (
          <>
            <p className="text-sm text-muted-foreground">
              El colchón para un imprevisto. Lo ideal es que cubra de 3 a 6 meses de lo que gastas
              {average
                ? `: con tu gasto de ${money(average)} al mes, entre ${money(average * 3)} y ${money(average * EMERGENCY_MONTHS_MAX)}`
                : ''}
              .
            </p>
            <button type="button" onClick={() => setAdding('emergency_fund')} className={addButton}>
              Crear mi fondo de emergencia
            </button>
          </>
        )}
      </section>

      <section className="flex flex-col gap-2">
        <h3 className="text-lg font-bold">Metas</h3>
        {custom.length === 0 && adding !== 'custom' && (
          <p className="rounded-2xl border border-dashed border-border p-5 text-center text-muted-foreground">
            Sin metas todavía. Un viaje, una moto, la entrada de una casa: ponle nombre y monto y
            verás cuánto falta.
          </p>
        )}
        <ul className="flex flex-col gap-2">
          {byStatus('active').map(({ goal }) => (
            <GoalRow key={goal.id} goal={goal} average={average} today={today} />
          ))}
        </ul>
        {adding === 'custom' ? (
          <section className={cardClass}>
            <h3 className="text-lg font-bold">Nueva meta</h3>
            {form('custom')}
          </section>
        ) : (
          <button type="button" onClick={() => setAdding('custom')} className={addButton}>
            Agregar una meta
          </button>
        )}
      </section>

      {(['achieved', 'archived'] as const).map(
        (status) =>
          byStatus(status).length > 0 && (
            <section key={status} className="flex flex-col gap-2">
              <h3 className="mt-2 text-lg font-bold">
                {status === 'achieved' ? 'Cumplidas' : 'Archivadas'}
              </h3>
              <ul className="flex flex-col gap-2 opacity-80">
                {byStatus(status).map(({ goal }) => (
                  <GoalRow key={goal.id} goal={goal} average={average} today={today} />
                ))}
              </ul>
            </section>
          ),
      )}
    </div>
  )
}

/** Six boxes, one per month of spending, filled as far as the fund covers (as in the prototype). */
function EmergencyFund({
  goal,
  average,
  spendingMonths,
  today,
  locale,
}: {
  goal: Goal
  average: number | null
  spendingMonths: number
  today: string
  locale: string
}) {
  const { money } = useMoney()
  const figures = goalFigures(goal, average, today)
  const covered = figures.monthsCovered ?? 0
  return (
    <Link to={`/savings/goals/${goal.id}`} className="flex flex-col gap-3 hover:opacity-90">
      <span className="flex gap-1.5" aria-hidden>
        {Array.from({ length: EMERGENCY_MONTHS_MAX }, (_, index) => (
          <span
            key={index}
            className={`h-6 flex-1 rounded ${
              covered >= index + 1
                ? 'bg-success'
                : index + 1 <= (goal.emergencyMonths ?? 0)
                  ? 'border border-dashed border-success bg-muted'
                  : 'bg-muted'
            }`}
          />
        ))}
      </span>
      <span className="flex items-baseline justify-between gap-3">
        <span className="font-semibold">{goal.name}</span>
        <span className="font-bold tabular-nums">{money(goal.savedCents)}</span>
      </span>
      <span className="text-sm">
        {!average ? (
          'Cuando tengas gastos anotados en un mes completo, verás cuántos meses cubre.'
        ) : (
          <>
            Cubre <b>{monthsText(covered, locale)}</b> de tu gasto ({money(average)} al mes,
            promedio de {monthsText(spendingMonths, locale)}).{' '}
            {figures.remainingCents
              ? `Te faltan ${money(figures.remainingCents)} para ${monthsText(goal.emergencyMonths ?? 0, locale)}.`
              : `Ya cubres los ${monthsText(goal.emergencyMonths ?? 0, locale)} que te propusiste.`}
          </>
        )}
      </span>
    </Link>
  )
}

function GoalRow({ goal, average, today }: { goal: Goal; average: number | null; today: string }) {
  const { money } = useMoney()
  const figures = goalFigures(goal, average, today)
  const progress = figures.targetCents ? Math.min(1, goal.savedCents / figures.targetCents) : 0
  const details: string[] = []
  if (figures.status === 'achieved') details.push('Meta cumplida')
  else if (figures.remainingCents) {
    details.push(`Faltan ${money(figures.remainingCents)}`)
    if (figures.monthlyNeededCents) details.push(`${money(figures.monthlyNeededCents)} al mes`)
    else if (figures.estimatedDate) {
      details.push(`a tu ritmo, en ${monthLabel(figures.estimatedDate).toLowerCase()}`)
    }
  }
  return (
    <li>
      <Link
        to={`/savings/goals/${goal.id}`}
        className="flex flex-col gap-2 rounded-2xl border border-border bg-card px-4 py-3 hover:bg-muted"
      >
        <span className="flex items-center gap-3">
          <span className="min-w-0 flex-1 truncate font-semibold">{goal.name}</span>
          <span className="text-sm tabular-nums">
            <b>{money(goal.savedCents)}</b>
            {figures.targetCents !== null && ` de ${money(figures.targetCents)}`}
          </span>
          <ChevronRight aria-hidden className="size-5 shrink-0 text-muted-foreground" />
        </span>
        <span className="h-2 overflow-hidden rounded-full bg-muted" aria-hidden>
          <span
            className="block h-full rounded-full bg-accent"
            style={{ width: `${progress * 100}%` }}
          />
        </span>
        {details.length > 0 && (
          <span className="text-sm text-muted-foreground">{details.join(' · ')}</span>
        )}
      </Link>
    </li>
  )
}
