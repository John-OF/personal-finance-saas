import type { Account, GoalContribution, GoalDetailResponse } from '@pf/shared'
import { ArrowLeft, ChevronDown } from 'lucide-react'
import { useCallback, useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { useMe } from '../../app/me-context'
import { LoadError } from '../../components/ui/load-error'
import { cardClass, dangerButton, primaryButton, secondaryButton } from '../../components/ui/styles'
import { useToast } from '../../components/ui/toast-context'
import { capitalize, dayName, longDate, longDateIn, monthLabel } from '../../lib/labels'
import { useLoad } from '../../lib/use-load'
import { useMoney } from '../../lib/use-money'
import { useToday } from '../../lib/use-today'
import { describeFailure } from '../auth/submit'
import { byId, useFinanceData } from '../finances/use-finance-data'
import { savingsApi } from './api'
import { ContributionForm, type ContributionDraft } from './ContributionForm'
import { goalFigures, goalUpdate, monthsText } from './figures'
import { GoalForm } from './GoalForm'

/** /savings/goals/:goalId: one goal or the emergency fund, with its contributions (plan §3.9). */
export function GoalDetailPage() {
  const { goalId = '' } = useParams()
  const detail = useLoad(useCallback(() => savingsApi.goal(goalId), [goalId]))
  const finance = useFinanceData()

  const error = detail.error ?? finance.error
  if (error) {
    return (
      <LoadError
        message={error}
        onRetry={() => {
          detail.reload()
          finance.reload()
        }}
      />
    )
  }
  if (!detail.data || !finance.data) return <p className="text-muted-foreground">Cargando…</p>
  return (
    <GoalDetail
      detail={detail.data}
      accounts={finance.data.accounts}
      reload={() => {
        detail.reload()
        finance.reload()
      }}
    />
  )
}

type Panel = { kind: 'contribution'; draft: ContributionDraft } | { kind: 'edit' } | null

function GoalDetail({
  detail,
  accounts,
  reload,
}: {
  detail: GoalDetailResponse
  accounts: Account[]
  reload: () => void
}) {
  const { goal, contributions, averageMonthlySpendingCents: average, spendingMonths } = detail
  const today = useToday(useMe().me.profile.timezone)
  const { money, locale } = useMoney()
  const toast = useToast()
  const navigate = useNavigate()
  const [panel, setPanel] = useState<Panel>(null)
  const [confirmingDelete, setConfirmingDelete] = useState(false)
  const accountsById = useMemo(() => byId(accounts), [accounts])
  const figures = goalFigures(goal, average, today)
  const goalAccount = goal.accountId ? accountsById.get(goal.accountId) : undefined
  const emergency = goal.type === 'emergency_fund'
  const progress = figures.targetCents ? Math.min(1, goal.savedCents / figures.targetCents) : 0

  const newDraft = (direction: 'in' | 'out'): ContributionDraft => ({
    id: null,
    direction,
    amountCents: direction === 'in' ? figures.monthlyNeededCents || null : null,
    date: today,
    accountId: null,
    note: '',
  })

  async function removeContribution(contribution: GoalContribution) {
    try {
      await savingsApi.deleteContribution(goal.id, contribution.id)
      reload()
      toast(
        contribution.transactionId
          ? 'Aporte borrado, con la transferencia que hizo'
          : 'Aporte borrado',
      )
    } catch (err) {
      toast(describeFailure(err).message)
    }
  }

  async function setArchived(value: boolean) {
    try {
      await savingsApi.updateGoal(goal.id, { archived: value })
      reload()
      toast(value ? `Archivada: ${goal.name}` : `Reabierta: ${goal.name}`)
    } catch (err) {
      toast(describeFailure(err).message)
    }
  }

  async function remove() {
    try {
      await savingsApi.deleteGoal(goal.id)
      toast(`Borrada: ${goal.name}`)
      void navigate('/savings')
    } catch (err) {
      toast(describeFailure(err).message)
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <Link to="/savings" className="flex items-center gap-1 text-sm font-semibold text-link">
        <ArrowLeft aria-hidden className="size-4" /> Ahorro
      </Link>
      <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-1">
        <div className="min-w-0">
          <h2 className="truncate text-2xl">{goal.name}</h2>
          <p className="text-sm text-muted-foreground">
            {emergency ? 'Fondo de emergencia' : 'Meta'}
            {goalAccount && ` · en ${goalAccount.name}`}
            {figures.status === 'achieved' && ' · Cumplida'}
            {figures.status === 'archived' && ' · Archivada'}
          </p>
        </div>
        <p className="text-right">
          <span className="block text-xs tracking-wide text-muted-foreground uppercase">
            Llevas
          </span>
          <span className="font-heading text-2xl font-bold tabular-nums">
            {money(goal.savedCents)}
          </span>
        </p>
      </div>

      <section className={cardClass}>
        {figures.targetCents !== null && (
          <span className="h-2.5 overflow-hidden rounded-full bg-muted" aria-hidden>
            <span
              className="block h-full rounded-full bg-accent"
              style={{ width: `${progress * 100}%` }}
            />
          </span>
        )}
        <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm sm:grid-cols-3">
          <Figure
            label="Objetivo"
            value={figures.targetCents === null ? '—' : money(figures.targetCents)}
          />
          <Figure
            label="Te falta"
            value={figures.remainingCents === null ? '—' : money(figures.remainingCents)}
          />
          {goal.targetDate && <Figure label="Para el" value={longDateIn(goal.targetDate, today)} />}
          {figures.monthsCovered !== null && (
            <Figure label="Cubre" value={monthsText(figures.monthsCovered, locale)} />
          )}
          {figures.paceCents !== null && (
            <Figure label="Tu ritmo" value={`${money(figures.paceCents)} al mes`} />
          )}
        </dl>
        <GoalAdvice
          figures={figures}
          targetDate={goal.targetDate}
          emergency={emergency}
          average={average}
          spendingMonths={spendingMonths}
          months={goal.emergencyMonths}
          locale={locale}
          today={today}
        />
      </section>

      {panel?.kind === 'contribution' ? (
        <section className={cardClass}>
          <h3 className="text-lg font-bold">
            {panel.draft.id
              ? 'Editar'
              : panel.draft.direction === 'in'
                ? 'Anotar un aporte'
                : 'Sacar dinero'}
          </h3>
          <ContributionForm
            key={panel.draft.id ?? panel.draft.direction}
            draft={panel.draft}
            goalAccount={goalAccount}
            accounts={accounts}
            today={today}
            onCancel={() => setPanel(null)}
            onSubmit={async (input) => {
              const { id } = panel.draft
              if (id) await savingsApi.updateContribution(goal.id, id, input)
              else await savingsApi.createContribution(goal.id, input)
              setPanel(null)
              reload()
              toast(
                input.amountCents > 0 ? `Aporte de ${money(input.amountCents)}` : 'Retiro anotado',
              )
            }}
          />
        </section>
      ) : (
        !goal.archived && (
          <div className="grid grid-cols-[2fr_1fr] gap-2">
            <button
              type="button"
              onClick={() => setPanel({ kind: 'contribution', draft: newDraft('in') })}
              className={primaryButton}
            >
              Aportar
            </button>
            <button
              type="button"
              disabled={goal.savedCents <= 0}
              onClick={() => setPanel({ kind: 'contribution', draft: newDraft('out') })}
              className="h-11 rounded-xl border border-border font-semibold hover:bg-muted disabled:opacity-50"
            >
              Sacar
            </button>
          </div>
        )
      )}

      <section className="flex flex-col gap-2">
        <h3 className="text-lg font-bold">Aportes</h3>
        {contributions.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {goal.initialSavedCents > 0
              ? `Empezaste con ${money(goal.initialSavedCents)}. Todavía no anotas aportes.`
              : 'Todavía no anotas aportes.'}
          </p>
        ) : (
          <Contributions
            items={contributions}
            accounts={accountsById}
            onEdit={(contribution) => {
              setPanel({
                kind: 'contribution',
                draft: {
                  id: contribution.id,
                  direction: contribution.amountCents > 0 ? 'in' : 'out',
                  amountCents: Math.abs(contribution.amountCents),
                  date: contribution.date,
                  accountId: contribution.accountId,
                  note: contribution.note,
                },
              })
              window.scrollTo({ top: 0 })
            }}
            onDelete={(contribution) => void removeContribution(contribution)}
          />
        )}
      </section>

      {panel?.kind === 'edit' ? (
        <section className={cardClass}>
          <h3 className="text-lg font-bold">Editar {goal.name}</h3>
          <GoalForm
            type={goal.type}
            goal={goal}
            accounts={accounts}
            averageSpendingCents={average}
            today={today}
            submitLabel="Guardar cambios"
            onCancel={() => setPanel(null)}
            onSubmit={async (values) => {
              await savingsApi.updateGoal(goal.id, goalUpdate(goal.type, values))
              setPanel(null)
              reload()
              toast('Cambios guardados')
            }}
          />
        </section>
      ) : (
        <div className="flex flex-wrap gap-2 border-t border-border pt-4">
          <button
            type="button"
            onClick={() => setPanel({ kind: 'edit' })}
            className={secondaryButton}
          >
            {emergency ? 'Editar el fondo' : 'Editar la meta'}
          </button>
          <button
            type="button"
            onClick={() => void setArchived(!goal.archived)}
            className={secondaryButton}
          >
            {goal.archived ? 'Reabrir' : 'Archivar'}
          </button>
          {confirmingDelete ? (
            <>
              <button
                type="button"
                onClick={() => void remove()}
                className="h-10 rounded-lg bg-destructive px-3 text-sm font-semibold text-background hover:opacity-90"
              >
                Sí, borrar
              </button>
              <button
                type="button"
                onClick={() => setConfirmingDelete(false)}
                className={secondaryButton}
              >
                No
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmingDelete(true)}
              className={dangerButton}
            >
              Borrar
            </button>
          )}
        </div>
      )}
      {confirmingDelete && (
        <p className="text-sm text-muted-foreground">
          Borrar {emergency ? 'el fondo' : 'la meta'} borra sus aportes. Tus cuentas no cambian: el
          dinero que movieron los aportes se queda donde está, como transferencias normales.
        </p>
      )}
    </div>
  )
}

function Figure({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-xs tracking-wide text-muted-foreground uppercase">{label}</dt>
      <dd className="font-bold tabular-nums">{value}</dd>
    </div>
  )
}

/** One sentence on what to do next: how much a month, or when it will be reached. */
function GoalAdvice({
  figures,
  targetDate,
  emergency,
  average,
  spendingMonths,
  months,
  locale,
  today,
}: {
  figures: ReturnType<typeof goalFigures>
  targetDate: string | null
  emergency: boolean
  average: number | null
  spendingMonths: number
  months: number | null
  locale: string
  today: string
}) {
  const { money } = useMoney()
  // No complete month yet, or one without expenses: nothing to measure the fund against.
  if (emergency && !average) {
    return (
      <p className="text-sm text-muted-foreground">
        El objetivo sale de tu gasto mensual. Cuando tengas gastos anotados en un mes completo,
        verás cuánto necesitas.
      </p>
    )
  }
  if (figures.status === 'achieved') {
    return <p className="text-sm font-semibold text-success">¡Lo lograste! Llegaste al objetivo.</p>
  }
  const parts: string[] = []
  if (emergency && average) {
    parts.push(
      `${monthsText(months ?? 0, locale)} de tu gasto promedio (${money(average)} al mes en ${monthsText(spendingMonths, locale)}).`,
    )
  }
  if (targetDate && figures.monthlyNeededCents === null) {
    parts.push(`La fecha (${longDateIn(targetDate, today)}) ya pasó: elige otra al editar.`)
  } else if (figures.monthlyNeededCents) {
    parts.push(`Para llegar a tiempo, aparta ${money(figures.monthlyNeededCents)} al mes.`)
  }
  if (figures.estimatedDate && figures.paceCents) {
    parts.push(`A tu ritmo actual llegas en ${monthLabel(figures.estimatedDate).toLowerCase()}.`)
  } else if (!targetDate) {
    parts.push('Aporta con regularidad y te diremos cuándo llegas.')
  }
  return <p className="text-sm">{parts.join(' ')}</p>
}

function Contributions({
  items,
  accounts,
  onEdit,
  onDelete,
}: {
  items: GoalContribution[]
  accounts: Map<string, Account>
  onEdit: (item: GoalContribution) => void
  onDelete: (item: GoalContribution) => void
}) {
  const { money } = useMoney()
  const [open, setOpen] = useState<string | null>(null)
  return (
    <ul className="overflow-hidden rounded-2xl border border-border bg-card">
      {items.map((item) => {
        const isOpen = open === item.id
        const other = item.accountId ? accounts.get(item.accountId)?.name : undefined
        const details = [
          other && (item.amountCents > 0 ? `desde ${other}` : `a ${other}`),
          item.note || undefined,
        ].filter(Boolean)
        return (
          <li key={item.id} className="border-t border-dashed border-border first:border-t-0">
            <button
              type="button"
              aria-expanded={isOpen}
              onClick={() => setOpen(isOpen ? null : item.id)}
              className="grid min-h-14 w-full grid-cols-[1fr_auto_18px] items-center gap-3 py-2 pr-3.5 pl-4 text-left"
            >
              <span className="min-w-0">
                <span className="block truncate font-semibold">
                  {capitalize(dayName(item.date))} {longDate(item.date)}
                </span>
                {details.length > 0 && (
                  <span className="block truncate text-sm text-muted-foreground">
                    {details.join(' · ')}
                  </span>
                )}
              </span>
              <span
                className={`text-right font-bold tabular-nums ${item.amountCents < 0 ? 'text-destructive' : 'text-success'}`}
              >
                {item.amountCents < 0 ? '−' : '+'}
                {money(Math.abs(item.amountCents))}
              </span>
              <ChevronDown
                aria-hidden
                className={`size-[18px] text-muted-foreground transition-transform ${isOpen ? 'rotate-180' : ''}`}
              />
            </button>
            {isOpen && (
              <div className="flex gap-1.5 px-4 pb-3">
                <button
                  type="button"
                  onClick={() => {
                    setOpen(null)
                    onEdit(item)
                  }}
                  className="h-9 rounded-lg border border-border px-3 text-sm font-semibold hover:bg-muted"
                >
                  Editar
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setOpen(null)
                    onDelete(item)
                  }}
                  className="h-9 rounded-lg px-3 text-sm font-semibold text-destructive hover:bg-muted"
                >
                  Borrar
                </button>
              </div>
            )}
          </li>
        )
      })}
    </ul>
  )
}
