import {
  isLoanOverdue,
  loanStatus,
  periodInterestCents,
  whatsappUrl,
  type Contact,
  type Loan,
  type LoanDetailResponse,
  type Transaction,
} from '@pf/shared'
import { ArrowLeft, MessageCircle } from 'lucide-react'
import { useCallback, useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { LoadError } from '../../components/ui/load-error'
import { useToast } from '../../components/ui/toast-context'
import { longDate } from '../../lib/labels'
import { useLoad } from '../../lib/use-load'
import { useMoney } from '../../lib/use-money'
import { describeFailure } from '../auth/submit'
import { financeApi } from '../finances/api'
import { byId } from '../finances/use-finance-data'
import { debtsApi } from './api'
import { cardClass, dangerButton, primaryButton, secondaryButton, useDebts } from './debts-context'
import { PER_PERIOD, percentText } from './labels'
import { LoanForm } from './LoanForm'
import { MovementList } from './MovementList'
import { PaymentForm } from './PaymentForm'

/** /debts/loans/:loanId: one loan, what came back of it and a WhatsApp reminder (plan §3.6). */
export function LoanDetailPage() {
  const { loanId = '' } = useParams()
  const load = useCallback(() => debtsApi.loan(loanId), [loanId])
  const detail = useLoad(load)

  if (detail.error) return <LoadError message={detail.error} onRetry={detail.reload} />
  if (!detail.data) return <p className="text-muted-foreground">Cargando…</p>
  return <LoanDetail detail={detail.data} reloadDetail={detail.reload} />
}

type Panel = { kind: 'collect'; editing: Transaction | null } | { kind: 'edit' } | null

/** The reminder's text, friendly and with the figures; the user can still change it in WhatsApp. */
function reminderText(
  loan: Loan,
  contact: Contact,
  money: (cents: number) => string,
  today: string,
) {
  const first = contact.name.split(' ')[0] ?? contact.name
  const owed =
    loan.collectedPrincipalCents > 0
      ? `los ${money(loan.balanceCents)} que me faltan del préstamo del ${longDate(loan.date)}`
      : `los ${money(loan.balanceCents)} que te presté el ${longDate(loan.date)}`
  const when =
    loan.expectedReturnDate && loan.expectedReturnDate < today
      ? ` Habíamos quedado para el ${longDate(loan.expectedReturnDate)}.`
      : ''
  return `Hola ${first}, te escribo por ${owed}.${when} ¿Cuándo crees que me los puedas devolver? ¡Gracias!`
}

function LoanDetail({
  detail,
  reloadDetail,
}: {
  detail: LoanDetailResponse
  reloadDetail: () => void
}) {
  const { loan, collections } = detail
  const { contacts, finance, today, reload } = useDebts()
  const { money, locale } = useMoney()
  const toast = useToast()
  const navigate = useNavigate()
  const [panel, setPanel] = useState<Panel>(null)
  const [confirmingDelete, setConfirmingDelete] = useState(false)
  const accounts = useMemo(() => byId(finance.accounts), [finance.accounts])
  const refresh = () => {
    reloadDetail()
    reload()
  }

  const contact = contacts.find(({ id }) => id === loan.contactId)
  const name = contact?.name ?? '?'
  const status = loanStatus(loan.balanceCents, loan.writtenOff)
  const overdue = isLoanOverdue(loan, today)
  const periodInterest = periodInterestCents(
    loan.balanceCents,
    loan.annualRateBp,
    loan.paymentFrequency,
  )

  async function removeCollection(collection: Transaction) {
    try {
      await financeApi.deleteTransaction(collection.id)
      refresh()
      toast(`Cobro borrado: ${money(collection.amountCents)}`, {
        action: {
          label: 'Deshacer',
          run: () => {
            financeApi
              .restoreTransaction(collection.id)
              .then(refresh, () => toast('No se pudo deshacer.'))
          },
        },
      })
    } catch (err) {
      toast(describeFailure(err).message)
    }
  }

  async function setWrittenOff(value: boolean) {
    try {
      await debtsApi.updateLoan(loan.id, { writtenOff: value })
      refresh()
      toast(value ? 'Marcado como incobrable' : 'Vuelve a contar como pendiente')
    } catch (err) {
      toast(describeFailure(err).message)
    }
  }

  async function remove() {
    try {
      await debtsApi.deleteLoan(loan.id)
      reload()
      toast(`Préstamo a ${name} borrado`)
      void navigate('/debts/loans')
    } catch (err) {
      toast(describeFailure(err).message)
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <Link to="/debts/loans" className="flex items-center gap-1 text-sm font-semibold text-link">
        <ArrowLeft aria-hidden className="size-4" /> Lo que te deben
      </Link>
      <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-1">
        <div className="min-w-0">
          <h2 className="truncate text-2xl">{name}</h2>
          <p className="text-sm text-muted-foreground">
            Le prestaste {money(loan.amountCents)} el {longDate(loan.date)}
            {status === 'collected' && ' · Cobrado'}
            {status === 'written_off' && ' · Incobrable'}
          </p>
        </div>
        <p className="text-right">
          <span className="block text-xs tracking-wide text-muted-foreground uppercase">
            Te debe
          </span>
          <span className="font-heading text-2xl font-bold tabular-nums">
            {money(Math.max(0, loan.balanceCents))}
          </span>
        </p>
      </div>

      <section className={cardClass}>
        <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm sm:grid-cols-3">
          <Figure label="Te devolvió" value={money(loan.collectedPrincipalCents)} />
          {loan.collectedInterestCents > 0 && (
            <Figure label="Intereses cobrados" value={money(loan.collectedInterestCents)} />
          )}
          {loan.expectedReturnDate && (
            <Figure
              label="Lo devuelve el"
              value={longDate(loan.expectedReturnDate)}
              tone={overdue ? 'text-destructive' : undefined}
            />
          )}
          {loan.annualRateBp > 0 && (
            <Figure label="Interés anual" value={percentText(loan.annualRateBp, locale)} />
          )}
          {loan.installmentCents && (
            <Figure
              label="Cuota"
              value={`${money(loan.installmentCents)} ${PER_PERIOD[loan.paymentFrequency]}`}
            />
          )}
          <Figure
            label="Salió de"
            value={loan.accountId ? (accounts.get(loan.accountId)?.name ?? '?') : 'Ninguna cuenta'}
          />
        </dl>
        {loan.note && <p className="text-sm text-muted-foreground">{loan.note}</p>}
        {overdue && (
          <p className="text-sm font-semibold text-destructive">
            Ya pasó la fecha en que debía devolvértelo.
          </p>
        )}
      </section>

      {status === 'active' && contact && (
        <Reminder contact={contact} text={reminderText(loan, contact, money, today)} />
      )}

      {panel?.kind === 'collect' ? (
        <section className={cardClass}>
          <h3 className="text-lg font-bold">
            {panel.editing ? 'Editar el cobro' : 'Anotar lo que te devolvió'}
          </h3>
          <PaymentForm
            key={panel.editing?.id ?? 'new'}
            direction="in"
            editing={panel.editing}
            suggestedAmountCents={
              loan.installmentCents
                ? Math.min(loan.installmentCents, loan.balanceCents + periodInterest)
                : loan.balanceCents
            }
            suggestedInterestCents={periodInterest}
            onCancel={() => setPanel(null)}
            onSubmit={async (values) => {
              if (panel.editing) {
                await debtsApi.updateCollection(loan.id, panel.editing.id, values)
                toast('Cobro guardado')
              } else {
                await debtsApi.createCollection(loan.id, values)
                toast(`Cobro anotado: ${money(values.amountCents)}`)
              }
              setPanel(null)
              refresh()
            }}
          />
        </section>
      ) : (
        status === 'active' && (
          <button
            type="button"
            onClick={() => setPanel({ kind: 'collect', editing: null })}
            className={primaryButton}
          >
            Anotar lo que te devolvió
          </button>
        )
      )}

      <section className="flex flex-col gap-2">
        <h3 className="text-lg font-bold">Lo que te devolvió</h3>
        {collections.length === 0 ? (
          <p className="text-sm text-muted-foreground">Todavía no te devuelve nada.</p>
        ) : (
          <MovementList
            items={collections}
            accounts={accounts}
            interestWord="de interés"
            onEdit={(collection) => {
              setPanel({ kind: 'collect', editing: collection })
              window.scrollTo({ top: 0 })
            }}
            onDelete={(collection) => void removeCollection(collection)}
          />
        )}
      </section>

      {panel?.kind === 'edit' ? (
        <section className={cardClass}>
          <h3 className="text-lg font-bold">Editar el préstamo</h3>
          <LoanForm
            loan={loan}
            submitLabel="Guardar cambios"
            onCancel={() => setPanel(null)}
            onSubmit={async (input) => {
              await debtsApi.updateLoan(loan.id, input)
              setPanel(null)
              refresh()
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
            Editar el préstamo
          </button>
          {status !== 'collected' && (
            <button
              type="button"
              onClick={() => void setWrittenOff(!loan.writtenOff)}
              className={secondaryButton}
            >
              {loan.writtenOff ? 'Ya no es incobrable' : 'Marcar como incobrable'}
            </button>
          )}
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
          Borrar el préstamo borra también lo que te devolvió, y las cuentas vuelven a sus saldos de
          antes. Si no te lo van a pagar, mejor márcalo como incobrable.
        </p>
      )}
      {status === 'written_off' && (
        <p className="text-sm text-muted-foreground">
          Un préstamo incobrable deja de sumar a tu patrimonio. Si al final te paga, anota el cobro
          después de quitarle la marca.
        </p>
      )}
    </div>
  )
}

function Figure({
  label,
  value,
  tone,
}: {
  label: string
  value: string
  tone?: string | undefined
}) {
  return (
    <div>
      <dt className="text-xs tracking-wide text-muted-foreground uppercase">{label}</dt>
      <dd className={`font-bold tabular-nums ${tone ?? ''}`}>{value}</dd>
    </div>
  )
}

/** A wa.me link with the reminder ready to send, or how to add the phone for it. */
function Reminder({ contact, text }: { contact: Contact; text: string }) {
  if (!contact.phone) {
    return (
      <p className="text-sm text-muted-foreground">
        Para recordárselo por WhatsApp,{' '}
        <Link to="/debts/people" className="font-semibold text-link underline">
          añade su número
        </Link>
        .
      </p>
    )
  }
  return (
    <a
      href={whatsappUrl(contact.phone, text)}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={`Recordarle a ${contact.name} por WhatsApp`}
      className="flex h-11 items-center justify-center gap-2 rounded-xl border border-border bg-card font-semibold hover:bg-muted"
    >
      <MessageCircle aria-hidden className="size-5" />
      Recordárselo por WhatsApp
    </a>
  )
}
