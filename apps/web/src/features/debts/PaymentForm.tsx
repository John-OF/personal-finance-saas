import { addDays, isDateKey, TRANSACTION_NOTE_MAX_LENGTH, type Transaction } from '@pf/shared'
import { useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { FormAlert, SubmitButton, TextField } from '../../components/ui/form'
import { amountText, longDate } from '../../lib/labels'
import { useMoney } from '../../lib/use-money'
import { describeFailure, type FieldErrors } from '../auth/submit'
import { defaultAccountId, rememberAccount } from '../finances/remembered-account'
import { secondaryButton, useDebts } from './debts-context'
import { SelectField } from './fields'
import { accountChoices, readAmount } from './form-values'

export interface PaymentValues {
  date: string
  amountCents: number
  interestCents: number
  accountId: string
  note: string
  advanceNextPayment?: boolean
}

const chipClass =
  'h-10 shrink-0 rounded-full border border-border px-4 text-[0.95rem] font-semibold aria-pressed:border-foreground aria-pressed:bg-foreground aria-pressed:text-background'

/**
 * A payment to a debt or money a loan brought back: the amount, the part of it that is interest
 * (an expense when paying, income when collecting), the account and the date. Editing fills it with
 * the transaction.
 */
export function PaymentForm({
  direction,
  editing,
  suggestedAmountCents,
  suggestedInterestCents,
  nextPaymentDate,
  advancedDate,
  onSubmit,
  onCancel,
}: {
  /** Out of an account (a debt payment) or into one (a loan collection). */
  direction: 'out' | 'in'
  editing: Transaction | null
  /** The installment, or what is left when that is less. */
  suggestedAmountCents: number | null
  /** One period of interest on the balance. */
  suggestedInterestCents: number
  /** For "move the next payment to …": the debt's next payment and the one after. */
  nextPaymentDate?: string | null
  advancedDate?: string | null
  onSubmit: (values: PaymentValues) => Promise<void>
  onCancel: () => void
}) {
  const { finance, today } = useDebts()
  const { symbol, locale } = useMoney()
  const text = (cents: number | null) => (cents ? amountText(cents, locale) : '')
  const [amount, setAmount] = useState(text(editing?.amountCents ?? suggestedAmountCents))
  const [interest, setInterest] = useState(
    editing ? amountText(editing.interestCents, locale) : text(suggestedInterestCents),
  )
  const [date, setDate] = useState(editing?.date ?? today)
  const [accountId, setAccountId] = useState(
    editing?.accountId ?? defaultAccountId(finance.accounts),
  )
  const [note, setNote] = useState(editing?.note ?? '')
  // Paying the installment that was due: the next one moves a period forward.
  const [advance, setAdvance] = useState(!editing && Boolean(nextPaymentDate))
  const [errors, setErrors] = useState<FieldErrors>({})
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const choices = accountChoices(finance.accounts, accountId)

  if (choices.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        {direction === 'out'
          ? 'Los pagos salen de una cuenta.'
          : 'Los cobros entran en una cuenta.'}{' '}
        <Link to="/accounts" className="font-semibold text-link underline">
          Crea tu primera cuenta
        </Link>
      </p>
    )
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const paid = readAmount(amount, { required: true })
    const ofInterest = readAmount(interest, { required: false })
    const typed: FieldErrors = {}
    if ('error' in paid) typed.amountCents = [paid.error]
    if ('error' in ofInterest) typed.interestCents = [ofInterest.error]
    if ('error' in paid || 'error' in ofInterest) {
      setErrors(typed)
      return
    }
    const values: PaymentValues = {
      date,
      amountCents: paid.cents ?? 0,
      interestCents: ofInterest.cents ?? 0,
      accountId,
      note: note.trim(),
      ...(advance && nextPaymentDate && { advanceNextPayment: true }),
    }
    if (values.interestCents > values.amountCents) {
      setErrors({ interestCents: ['El interés no puede ser mayor que el pago.'] })
      return
    }
    setErrors({})
    setError(null)
    setBusy(true)
    try {
      await onSubmit(values)
      rememberAccount(accountId)
    } catch (err) {
      const failure = describeFailure(err)
      setErrors(failure.fields)
      setError(failure.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <form noValidate onSubmit={(event) => void submit(event)} className="flex flex-col gap-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField
          label={`${direction === 'out' ? 'Pagaste' : 'Te pagaron'} (${symbol})`}
          name="amountCents"
          inputMode="decimal"
          autoComplete="off"
          placeholder="0"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          errors={errors.amountCents}
        />
        <TextField
          label={`De eso, interés (${symbol})`}
          name="interestCents"
          inputMode="decimal"
          autoComplete="off"
          placeholder="0"
          value={interest}
          onChange={(e) => setInterest(e.target.value)}
          errors={errors.interestCents}
        />
      </div>
      <p className="-mt-2 text-sm text-muted-foreground">
        {direction === 'out'
          ? 'El interés cuenta como gasto; el resto baja la deuda. Si no lo sabes, deja el estimado.'
          : 'El interés cuenta como ingreso; el resto baja lo que te deben.'}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        {[
          { label: 'Hoy', value: today },
          { label: 'Ayer', value: addDays(today, -1) },
        ].map((chip) => (
          <button
            key={chip.label}
            type="button"
            aria-pressed={date === chip.value}
            onClick={() => setDate(chip.value)}
            className={chipClass}
          >
            {chip.label}
          </button>
        ))}
        <input
          type="date"
          aria-label="Fecha"
          value={date}
          max={today}
          onChange={(e) => {
            if (isDateKey(e.target.value)) setDate(e.target.value)
          }}
          className="h-10 min-w-0 flex-1 rounded-full border border-border bg-transparent px-4 text-[0.95rem]"
        />
      </div>
      <SelectField
        label={direction === 'out' ? 'Salió de' : 'Entró en'}
        name="accountId"
        value={accountId}
        onChange={setAccountId}
        errors={errors.accountId}
      >
        {choices.map(({ id, name }) => (
          <option key={id} value={id}>
            {name}
          </option>
        ))}
      </SelectField>
      <TextField
        label="Nota (opcional)"
        name="note"
        value={note}
        maxLength={TRANSACTION_NOTE_MAX_LENGTH}
        autoComplete="off"
        onChange={(e) => setNote(e.target.value)}
        errors={errors.note}
      />
      {nextPaymentDate && advancedDate && !editing && (
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={advance}
            onChange={(e) => setAdvance(e.target.checked)}
            className="size-4"
          />
          Es la cuota del {longDate(nextPaymentDate)}: el próximo pago pasa al{' '}
          {longDate(advancedDate)}
        </label>
      )}
      {error && <FormAlert>{error}</FormAlert>}
      <div className="flex flex-wrap gap-2">
        <SubmitButton busy={busy} busyLabel="Guardando…">
          {editing ? 'Guardar cambios' : direction === 'out' ? 'Anotar el pago' : 'Anotar el cobro'}
        </SubmitButton>
        <button type="button" onClick={onCancel} className={secondaryButton}>
          Cancelar
        </button>
      </div>
    </form>
  )
}
