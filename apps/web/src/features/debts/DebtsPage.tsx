import { coversInterest, debtStatus, payoff, payoffDate, type Debt } from '@pf/shared'
import { ChevronRight, TriangleAlert } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { useToast } from '../../components/ui/toast-context'
import { monthLabel, shortDate } from '../../lib/labels'
import { useMoney } from '../../lib/use-money'
import { debtsApi } from './api'
import { cardClass, useDebts } from './debts-context'
import { DebtForm } from './DebtForm'
import { installments, PER_PERIOD } from './labels'
import { StrategyCard } from './StrategyCard'

/** /debts: what the user owes (plan §3.5), the prototype's "Deudas" with real payments. */
export function DebtsPage() {
  const { debts, contacts, reload } = useDebts()
  const { money } = useMoney()
  const toast = useToast()
  const navigate = useNavigate()
  const [adding, setAdding] = useState(false)

  const byStatus = (status: ReturnType<typeof debtStatus>) =>
    debts.filter((debt) => debtStatus(debt.balanceCents, debt.archived) === status)
  const active = byStatus('active')
  const paid = byStatus('paid')
  const archived = byStatus('archived')
  const total = active.reduce((sum, { balanceCents }) => sum + balanceCents, 0)
  const contactNames = new Map(contacts.map(({ id, name }) => [id, name]))

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-1">
        <h2 className="text-2xl">Lo que debes</h2>
        <p className="font-heading text-2xl font-bold text-destructive tabular-nums">
          {money(total)}
        </p>
      </div>

      {active.length === 0 && !adding && (
        <p className="rounded-2xl border border-dashed border-border p-5 text-center text-muted-foreground">
          {debts.length === 0
            ? 'No tienes deudas anotadas. Si tienes un préstamo o algo fiado, anótalo para ver cuándo terminas de pagar.'
            : 'No debes nada ahora mismo.'}
        </p>
      )}
      <ul className="flex flex-col gap-2">
        {active.map((debt) => (
          <DebtRow key={debt.id} debt={debt} contactName={contactNames.get(debt.contactId ?? '')} />
        ))}
      </ul>

      {adding ? (
        <section className={cardClass}>
          <h3 className="text-lg font-bold">Nueva deuda</h3>
          <DebtForm
            submitLabel="Anotar la deuda"
            onCancel={() => setAdding(false)}
            onSubmit={async (input) => {
              const debt = await debtsApi.createDebt(input)
              setAdding(false)
              reload()
              toast(`Deuda anotada: ${debt.name}`)
              void navigate(`/debts/${debt.id}`)
            }}
          />
        </section>
      ) : (
        <button
          type="button"
          onClick={() => setAdding(true)}
          className="h-11 rounded-xl border border-dashed border-border font-semibold hover:bg-muted"
        >
          Anotar una deuda
        </button>
      )}

      {active.length > 1 && <StrategyCard debts={active} />}

      {paid.length > 0 && (
        <section className="flex flex-col gap-2">
          <h3 className="mt-2 text-lg font-bold">Pagadas</h3>
          <ul className="flex flex-col gap-2 opacity-80">
            {paid.map((debt) => (
              <DebtRow
                key={debt.id}
                debt={debt}
                contactName={contactNames.get(debt.contactId ?? '')}
              />
            ))}
          </ul>
        </section>
      )}
      {archived.length > 0 && (
        <section className="flex flex-col gap-2">
          <h3 className="mt-2 text-lg font-bold">Archivadas</h3>
          <ul className="flex flex-col gap-2 opacity-80">
            {archived.map((debt) => (
              <DebtRow
                key={debt.id}
                debt={debt}
                contactName={contactNames.get(debt.contactId ?? '')}
              />
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}

function DebtRow({ debt, contactName }: { debt: Debt; contactName: string | undefined }) {
  const { today } = useDebts()
  const { money } = useMoney()
  const status = debtStatus(debt.balanceCents, debt.archived)
  const terms = {
    balanceCents: debt.balanceCents,
    annualRateBp: debt.annualRateBp,
    installmentCents: debt.installmentCents,
    frequency: debt.paymentFrequency,
  }
  const ending = payoff(terms)
  const lastDate =
    ending && debt.nextPaymentDate
      ? payoffDate(debt.nextPaymentDate, debt.paymentFrequency, ending.payments)
      : null
  const owedAtMost = debt.openingBalanceCents + Math.max(0, debt.adjustmentsCents)
  const progress = owedAtMost > 0 ? Math.min(1, debt.paidPrincipalCents / owedAtMost) : 0
  const late = status === 'active' && debt.nextPaymentDate !== null && debt.nextPaymentDate < today

  const details: string[] = []
  if (status === 'active') {
    if (debt.installmentCents) {
      details.push(`${money(debt.installmentCents)} ${PER_PERIOD[debt.paymentFrequency]}`)
      if (ending) {
        details.push(
          `${installments(ending.payments)}${lastDate ? `, hasta ${monthLabel(lastDate).toLowerCase()}` : ''}`,
        )
      }
    } else {
      details.push('Sin cuota fija')
    }
  }

  return (
    <li>
      <Link
        to={`/debts/${debt.id}`}
        className="flex flex-col gap-2 rounded-2xl border border-border bg-card px-4 py-3 hover:bg-muted"
      >
        <span className="flex items-center gap-3">
          <span className="min-w-0 flex-1">
            <span className="block truncate font-semibold">{debt.name}</span>
            {contactName && (
              <span className="block truncate text-sm text-muted-foreground">{contactName}</span>
            )}
          </span>
          <span className="font-bold tabular-nums">{money(Math.max(0, debt.balanceCents))}</span>
          <ChevronRight aria-hidden className="size-5 shrink-0 text-muted-foreground" />
        </span>
        {status === 'active' && (
          <span className="h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden>
            <span
              className="block h-full rounded-full bg-success"
              style={{ width: `${progress * 100}%` }}
            />
          </span>
        )}
        {details.length > 0 && (
          <span className="text-sm text-muted-foreground">{details.join(' · ')}</span>
        )}
        {status === 'active' && debt.nextPaymentDate && (
          <span className={`text-sm ${late ? 'font-semibold text-destructive' : ''}`}>
            {late ? 'Pago atrasado desde el' : 'Próximo pago:'} {shortDate(debt.nextPaymentDate)}
          </span>
        )}
        {status === 'active' && !coversInterest(terms) && (
          <span className="flex items-center gap-1.5 text-sm font-semibold text-destructive">
            <TriangleAlert aria-hidden className="size-4 shrink-0" />
            La cuota no cubre el interés: la deuda crece.
          </span>
        )}
      </Link>
    </li>
  )
}
