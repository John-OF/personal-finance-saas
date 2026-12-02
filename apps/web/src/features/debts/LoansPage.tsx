import { isLoanOverdue, loanStatus, type Loan } from '@pf/shared'
import { ChevronRight } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { useToast } from '../../components/ui/toast-context'
import { shortDate } from '../../lib/labels'
import { useMoney } from '../../lib/use-money'
import { debtsApi } from './api'
import { cardClass, useDebts } from './debts-context'
import { LoanForm } from './LoanForm'

/** /debts/loans: money the user lent (plan §3.6). */
export function LoansPage() {
  const { loans, reload } = useDebts()
  const { money } = useMoney()
  const toast = useToast()
  const navigate = useNavigate()
  const [adding, setAdding] = useState(false)

  const byStatus = (status: ReturnType<typeof loanStatus>) =>
    loans.filter((loan) => loanStatus(loan.balanceCents, loan.writtenOff) === status)
  const active = byStatus('active')
  const collected = byStatus('collected')
  const writtenOff = byStatus('written_off')
  const total = active.reduce((sum, { balanceCents }) => sum + balanceCents, 0)

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-1">
        <h2 className="text-2xl">Lo que te deben</h2>
        <p className="font-heading text-2xl font-bold text-success tabular-nums">{money(total)}</p>
      </div>

      {active.length === 0 && !adding && (
        <p className="rounded-2xl border border-dashed border-border p-5 text-center text-muted-foreground">
          {loans.length === 0
            ? 'Si le prestas dinero a alguien, anótalo aquí para no perderle la pista.'
            : 'Nadie te debe nada ahora mismo.'}
        </p>
      )}
      <ul className="flex flex-col gap-2">
        {active.map((loan) => (
          <LoanRow key={loan.id} loan={loan} />
        ))}
      </ul>

      {adding ? (
        <section className={cardClass}>
          <h3 className="text-lg font-bold">Nuevo préstamo</h3>
          <LoanForm
            submitLabel="Anotar el préstamo"
            onCancel={() => setAdding(false)}
            onSubmit={async (input) => {
              const loan = await debtsApi.createLoan(input)
              setAdding(false)
              reload()
              toast(`Préstamo anotado: ${money(loan.amountCents)}`)
              void navigate(`/debts/loans/${loan.id}`)
            }}
          />
        </section>
      ) : (
        <button
          type="button"
          onClick={() => setAdding(true)}
          className="h-11 rounded-xl border border-dashed border-border font-semibold hover:bg-muted"
        >
          Anotar un préstamo
        </button>
      )}

      {collected.length > 0 && (
        <section className="flex flex-col gap-2">
          <h3 className="mt-2 text-lg font-bold">Cobrados</h3>
          <ul className="flex flex-col gap-2 opacity-80">
            {collected.map((loan) => (
              <LoanRow key={loan.id} loan={loan} />
            ))}
          </ul>
        </section>
      )}
      {writtenOff.length > 0 && (
        <section className="flex flex-col gap-2">
          <h3 className="mt-2 text-lg font-bold">Incobrables</h3>
          <ul className="flex flex-col gap-2 opacity-80">
            {writtenOff.map((loan) => (
              <LoanRow key={loan.id} loan={loan} />
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}

function LoanRow({ loan }: { loan: Loan }) {
  const { contacts, today } = useDebts()
  const { money } = useMoney()
  const name = contacts.find(({ id }) => id === loan.contactId)?.name ?? '?'
  const status = loanStatus(loan.balanceCents, loan.writtenOff)
  const overdue = isLoanOverdue(loan, today)
  const details = [`Le prestaste ${money(loan.amountCents)} el ${shortDate(loan.date)}`]
  if (status === 'active' && loan.collectedPrincipalCents > 0) {
    details.push(`te devolvió ${money(loan.collectedPrincipalCents)}`)
  }

  return (
    <li>
      <Link
        to={`/debts/loans/${loan.id}`}
        className="flex items-center gap-3 rounded-2xl border border-border bg-card px-4 py-3 hover:bg-muted"
      >
        <span className="min-w-0 flex-1">
          <span className="block truncate font-semibold">{name}</span>
          <span className="block text-sm text-muted-foreground">{details.join(' · ')}</span>
          {status === 'active' && loan.expectedReturnDate && (
            <span className={`block text-sm ${overdue ? 'font-semibold text-destructive' : ''}`}>
              {overdue ? 'Atrasado: debía devolverlo el' : 'Lo devuelve el'}{' '}
              {shortDate(loan.expectedReturnDate)}
            </span>
          )}
        </span>
        <span className="font-bold tabular-nums">
          {money(status === 'active' ? loan.balanceCents : loan.amountCents)}
        </span>
        <ChevronRight aria-hidden className="size-5 shrink-0 text-muted-foreground" />
      </Link>
    </li>
  )
}
