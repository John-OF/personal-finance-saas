import {
  ADJUSTMENT_REASON_MAX_LENGTH,
  addPaymentPeriods,
  coversInterest,
  debtStatus,
  payoff,
  payoffDate,
  periodInterestCents,
  type DebtAdjustment,
  type DebtDetailResponse,
  type Transaction,
} from '@pf/shared'
import { ArrowLeft, TriangleAlert } from 'lucide-react'
import { useCallback, useMemo, useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { FormAlert, SubmitButton, TextField } from '../../components/ui/form'
import { LoadError } from '../../components/ui/load-error'
import { useToast } from '../../components/ui/toast-context'
import { longDate, monthLabel } from '../../lib/labels'
import { useLoad } from '../../lib/use-load'
import { useMoney } from '../../lib/use-money'
import { describeFailure, type FieldErrors } from '../auth/submit'
import { financeApi } from '../finances/api'
import { byId } from '../finances/use-finance-data'
import { debtsApi } from './api'
import { cardClass, dangerButton, primaryButton, secondaryButton, useDebts } from './debts-context'
import { DebtForm } from './DebtForm'
import { readAmount } from '../../lib/form-values'
import { DEBT_TYPE_LABELS, installments, PER_PERIOD, percentText } from './labels'
import { MovementList } from './MovementList'
import { PaymentForm } from './PaymentForm'

/** /debts/:debtId: one debt, its payments and adjustments (plan §3.5). */
export function DebtDetailPage() {
  const { debtId = '' } = useParams()
  const load = useCallback(() => debtsApi.debt(debtId), [debtId])
  const detail = useLoad(load)

  if (detail.error) return <LoadError message={detail.error} onRetry={detail.reload} />
  if (!detail.data) return <p className="text-muted-foreground">Cargando…</p>
  return <DebtDetail detail={detail.data} reloadDetail={detail.reload} />
}

type Panel = { kind: 'pay'; editing: Transaction | null } | { kind: 'edit' } | null

function DebtDetail({
  detail,
  reloadDetail,
}: {
  detail: DebtDetailResponse
  reloadDetail: () => void
}) {
  const { debt, payments, adjustments } = detail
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

  const status = debtStatus(debt.balanceCents, debt.archived)
  const contact = contacts.find(({ id }) => id === debt.contactId)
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
  const periodInterest = periodInterestCents(
    debt.balanceCents,
    debt.annualRateBp,
    debt.paymentFrequency,
  )

  async function removePayment(payment: Transaction) {
    try {
      await financeApi.deleteTransaction(payment.id)
      refresh()
      toast(`Pago borrado: ${money(payment.amountCents)}`, {
        action: {
          label: 'Deshacer',
          run: () => {
            financeApi
              .restoreTransaction(payment.id)
              .then(refresh, () => toast('No se pudo deshacer.'))
          },
        },
      })
    } catch (err) {
      toast(describeFailure(err).message)
    }
  }

  async function setArchived(value: boolean) {
    try {
      await debtsApi.updateDebt(debt.id, { archived: value })
      refresh()
      toast(value ? `Archivada: ${debt.name}` : `Reabierta: ${debt.name}`)
    } catch (err) {
      toast(describeFailure(err).message)
    }
  }

  async function remove() {
    try {
      await debtsApi.deleteDebt(debt.id)
      reload()
      toast(`Borrada: ${debt.name}`)
      void navigate('/debts')
    } catch (err) {
      toast(describeFailure(err).message)
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <Link to="/debts" className="flex items-center gap-1 text-sm font-semibold text-link">
        <ArrowLeft aria-hidden className="size-4" /> Lo que debes
      </Link>
      <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-1">
        <div className="min-w-0">
          <h2 className="truncate text-2xl">{debt.name}</h2>
          <p className="text-sm text-muted-foreground">
            {DEBT_TYPE_LABELS[debt.type]}
            {contact && ` · ${contact.name}`}
            {status === 'paid' && ' · Pagada'}
            {status === 'archived' && ' · Archivada'}
          </p>
        </div>
        <p className="text-right">
          <span className="block text-xs tracking-wide text-muted-foreground uppercase">
            Te falta pagar
          </span>
          <span className="font-heading text-2xl font-bold tabular-nums">
            {money(Math.max(0, debt.balanceCents))}
          </span>
        </p>
      </div>

      <section className={cardClass}>
        <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm sm:grid-cols-3">
          <Figure label="Pagado de la deuda" value={money(debt.paidPrincipalCents)} />
          <Figure label="Intereses pagados" value={money(debt.paidInterestCents)} />
          <Figure label="Interés anual" value={percentText(debt.annualRateBp, locale)} />
          <Figure
            label="Cuota"
            value={
              debt.installmentCents
                ? `${money(debt.installmentCents)} ${PER_PERIOD[debt.paymentFrequency]}`
                : 'Sin cuota fija'
            }
          />
          {debt.nextPaymentDate && status === 'active' && (
            <Figure
              label="Próximo pago"
              value={longDate(debt.nextPaymentDate)}
              tone={debt.nextPaymentDate < today ? 'text-destructive' : undefined}
            />
          )}
          {debt.adjustmentsCents !== 0 && (
            <Figure label="Ajustes" value={money(debt.adjustmentsCents)} />
          )}
        </dl>
        {status === 'active' &&
          (ending ? (
            <p className="text-sm">
              Te {ending.payments === 1 ? 'falta' : 'faltan'} {installments(ending.payments)}
              {lastDate && <> (la última en {monthLabel(lastDate).toLowerCase()})</>}
              {ending.totalInterestCents > 0 && (
                <>
                  {' '}
                  y pagarás unos <b>{money(ending.totalInterestCents)}</b> más de interés
                </>
              )}
              .
            </p>
          ) : !coversInterest(terms) ? (
            <p className="flex items-start gap-1.5 text-sm font-semibold text-destructive">
              <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
              La cuota no cubre el interés ({money(periodInterest)}{' '}
              {PER_PERIOD[debt.paymentFrequency]}): el saldo crece en vez de bajar. Súbele aunque
              sea un poco.
            </p>
          ) : (
            <p className="text-sm text-muted-foreground">
              Sin cuota fija no se puede calcular cuándo terminas.
            </p>
          ))}
      </section>

      {panel?.kind === 'pay' ? (
        <section className={cardClass}>
          <h3 className="text-lg font-bold">
            {panel.editing ? 'Editar el pago' : 'Anotar un pago'}
          </h3>
          <PaymentForm
            key={panel.editing?.id ?? 'new'}
            direction="out"
            editing={panel.editing}
            suggestedAmountCents={
              debt.installmentCents
                ? Math.min(debt.installmentCents, debt.balanceCents + periodInterest)
                : null
            }
            suggestedInterestCents={periodInterest}
            nextPaymentDate={debt.nextPaymentDate}
            advancedDate={
              debt.nextPaymentDate
                ? addPaymentPeriods(debt.nextPaymentDate, debt.paymentFrequency, 1)
                : null
            }
            onCancel={() => setPanel(null)}
            onSubmit={async (values) => {
              if (panel.editing) {
                await debtsApi.updatePayment(debt.id, panel.editing.id, values)
                toast('Pago guardado')
              } else {
                await debtsApi.createPayment(debt.id, values)
                toast(`Pago anotado: ${money(values.amountCents)}`)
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
            onClick={() => setPanel({ kind: 'pay', editing: null })}
            className={primaryButton}
          >
            Anotar un pago
          </button>
        )
      )}

      <section className="flex flex-col gap-2">
        <h3 className="text-lg font-bold">Pagos</h3>
        {payments.length === 0 ? (
          <p className="text-sm text-muted-foreground">Todavía no anotas pagos de esta deuda.</p>
        ) : (
          <MovementList
            items={payments}
            accounts={accounts}
            interestWord="de interés"
            onEdit={(payment) => {
              setPanel({ kind: 'pay', editing: payment })
              window.scrollTo({ top: 0 })
            }}
            onDelete={(payment) => void removePayment(payment)}
          />
        )}
      </section>

      <Adjustments debtId={debt.id} adjustments={adjustments} onChange={refresh} />

      {panel?.kind === 'edit' ? (
        <section className={cardClass}>
          <h3 className="text-lg font-bold">Editar {debt.name}</h3>
          <DebtForm
            debt={debt}
            submitLabel="Guardar cambios"
            onCancel={() => setPanel(null)}
            onSubmit={async (input) => {
              await debtsApi.updateDebt(debt.id, input)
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
            Editar la deuda
          </button>
          <button
            type="button"
            onClick={() => void setArchived(!debt.archived)}
            className={secondaryButton}
          >
            {debt.archived ? 'Reabrir' : 'Archivar'}
          </button>
          {confirmingDelete ? (
            <>
              <button
                type="button"
                onClick={() => void remove()}
                className="h-10 rounded-lg bg-destructive px-3 text-sm font-semibold text-background hover:opacity-90"
              >
                Sí, borrar
                {debt.paymentCount === 1 && ' con su pago'}
                {debt.paymentCount > 1 && ` con sus ${debt.paymentCount} pagos`}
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
          Borrar la deuda borra también sus pagos y el dinero recibido, y las cuentas vuelven a sus
          saldos de antes. Para dejar de verla sin perder nada, archívala.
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

/** Changes to the balance that are not payments: interest charged, statement corrections. */
function Adjustments({
  debtId,
  adjustments,
  onChange,
}: {
  debtId: string
  adjustments: DebtAdjustment[]
  onChange: () => void
}) {
  const { today } = useDebts()
  const { money, symbol } = useMoney()
  const toast = useToast()
  const [open, setOpen] = useState(false)
  const [direction, setDirection] = useState<1 | -1>(1)
  const [amount, setAmount] = useState('')
  const [reason, setReason] = useState('')
  const [date, setDate] = useState(today)
  const [errors, setErrors] = useState<FieldErrors>({})
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const typed = readAmount(amount, { required: true })
    if ('error' in typed) {
      setErrors({ amountCents: [typed.error] })
      return
    }
    setBusy(true)
    setError(null)
    try {
      await debtsApi.createAdjustment(debtId, {
        date,
        amountCents: direction * (typed.cents ?? 0),
        reason: reason.trim(),
      })
      setOpen(false)
      setAmount('')
      setReason('')
      setErrors({})
      onChange()
      toast('Ajuste anotado')
    } catch (err) {
      const failure = describeFailure(err)
      setErrors(failure.fields)
      setError(failure.message)
    } finally {
      setBusy(false)
    }
  }

  async function remove(adjustment: DebtAdjustment) {
    try {
      await debtsApi.deleteAdjustment(debtId, adjustment.id)
      onChange()
      toast(`Ajuste borrado: ${adjustment.reason}`)
    } catch (err) {
      toast(describeFailure(err).message)
    }
  }

  return (
    <section className="flex flex-col gap-2">
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="text-lg font-bold">Ajustes</h3>
        {!open && (
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="text-sm font-semibold text-link hover:underline"
          >
            Anotar un ajuste
          </button>
        )}
      </div>
      <p className="text-sm text-muted-foreground">
        Para lo que cambia la deuda sin ser un pago: un interés o una multa que te cargaron, o una
        corrección según el estado de cuenta.
      </p>
      {open && (
        <form noValidate onSubmit={(event) => void submit(event)} className={cardClass}>
          <div
            role="group"
            aria-label="Sentido"
            className="grid grid-cols-2 gap-1 rounded-xl border border-border p-1"
          >
            {(
              [
                [1, 'La deuda subió'],
                [-1, 'La deuda bajó'],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                aria-pressed={direction === value}
                onClick={() => setDirection(value)}
                className="h-10 rounded-lg text-sm font-semibold text-muted-foreground aria-pressed:bg-foreground aria-pressed:text-background"
              >
                {label}
              </button>
            ))}
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField
              label={`Monto (${symbol})`}
              name="amountCents"
              inputMode="decimal"
              autoComplete="off"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              errors={errors.amountCents}
            />
            <TextField
              label="Fecha"
              name="date"
              type="date"
              value={date}
              max={today}
              onChange={(e) => setDate(e.target.value)}
              errors={errors.date}
            />
          </div>
          <TextField
            label="Motivo"
            name="reason"
            value={reason}
            maxLength={ADJUSTMENT_REASON_MAX_LENGTH}
            autoComplete="off"
            placeholder="Interés de mora, estado de cuenta…"
            onChange={(e) => setReason(e.target.value)}
            errors={errors.reason}
          />
          {error && <FormAlert>{error}</FormAlert>}
          <div className="flex flex-wrap gap-2">
            <SubmitButton busy={busy} busyLabel="Guardando…">
              Anotar el ajuste
            </SubmitButton>
            <button type="button" onClick={() => setOpen(false)} className={secondaryButton}>
              Cancelar
            </button>
          </div>
        </form>
      )}
      {adjustments.length > 0 && (
        <ul className="overflow-hidden rounded-2xl border border-border bg-card">
          {adjustments.map((adjustment) => (
            <li
              key={adjustment.id}
              className="flex items-center gap-3 border-t border-dashed border-border px-4 py-2 first:border-t-0"
            >
              <span className="min-w-0 flex-1">
                <span className="block truncate font-semibold">{adjustment.reason}</span>
                <span className="block text-sm text-muted-foreground">
                  {longDate(adjustment.date)}
                </span>
              </span>
              <span
                className={`font-bold tabular-nums ${adjustment.amountCents > 0 ? 'text-destructive' : 'text-success'}`}
              >
                {adjustment.amountCents > 0 ? '+' : '−'}
                {money(Math.abs(adjustment.amountCents))}
              </span>
              <button
                type="button"
                onClick={() => void remove(adjustment)}
                aria-label={`Borrar el ajuste ${adjustment.reason}`}
                className="h-9 rounded-lg px-2 text-sm font-semibold text-destructive hover:bg-muted"
              >
                Borrar
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
