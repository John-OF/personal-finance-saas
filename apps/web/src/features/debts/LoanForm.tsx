import {
  DEBT_NOTE_MAX_LENGTH,
  formErrors,
  loanInputSchema,
  PAYMENT_FREQUENCIES,
  type Loan,
  type LoanInput,
  type PaymentFrequency,
} from '@pf/shared'
import { useState, type FormEvent } from 'react'
import { FormAlert, SelectField, SubmitButton, TextField } from '../../components/ui/form'
import { amountText } from '../../lib/labels'
import { useMoney } from '../../lib/use-money'
import { describeFailure, type FieldErrors } from '../auth/submit'
import { defaultAccountId } from '../finances/remembered-account'
import { secondaryButton, useDebts } from './debts-context'
import { accountChoices, readAmount, readRate } from '../../lib/form-values'
import { ContactPicker } from './fields'
import { FREQUENCY_LABELS, rateText } from './labels'

/**
 * Lends money or edits a loan (plan §3.6). The money can come out of an account, where it
 * subtracts from the balance without counting as an expense.
 */
export function LoanForm({
  loan,
  submitLabel,
  onSubmit,
  onCancel,
}: {
  loan?: Loan
  submitLabel: string
  onSubmit: (input: LoanInput) => Promise<void>
  onCancel?: () => void
}) {
  const { contacts, finance, today, reload } = useDebts()
  const { symbol, locale } = useMoney()
  const [contactId, setContactId] = useState(loan?.contactId ?? '')
  const [amount, setAmount] = useState(loan ? amountText(loan.amountCents, locale) : '')
  const [date, setDate] = useState(loan?.date ?? today)
  const [accountId, setAccountId] = useState(
    loan ? (loan.accountId ?? '') : defaultAccountId(finance.accounts),
  )
  const [expectedReturnDate, setExpectedReturnDate] = useState(loan?.expectedReturnDate ?? '')
  const [rate, setRate] = useState(loan?.annualRateBp ? rateText(loan.annualRateBp, locale) : '')
  const [installment, setInstallment] = useState(
    loan?.installmentCents ? amountText(loan.installmentCents, locale) : '',
  )
  const [frequency, setFrequency] = useState<PaymentFrequency>(loan?.paymentFrequency ?? 'monthly')
  const [note, setNote] = useState(loan?.note ?? '')
  const [more, setMore] = useState(Boolean(loan?.annualRateBp || loan?.installmentCents))
  const [errors, setErrors] = useState<FieldErrors>({})
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const lent = readAmount(amount, { required: true })
    const installmentCents = readAmount(installment, { required: false })
    const annualRate = readRate(rate)
    const typed: FieldErrors = {}
    if ('error' in lent) typed.amountCents = [lent.error]
    if ('error' in installmentCents) typed.installmentCents = [installmentCents.error]
    if ('error' in annualRate) typed.annualRateBp = [annualRate.error]
    if ('error' in lent || 'error' in installmentCents || 'error' in annualRate) {
      setErrors(typed)
      return
    }
    const input: LoanInput = {
      contactId,
      amountCents: lent.cents ?? 0,
      date,
      expectedReturnDate: expectedReturnDate || null,
      annualRateBp: annualRate.bp,
      installmentCents: installmentCents.cents,
      paymentFrequency: frequency,
      note: note.trim(),
      accountId: accountId || null,
    }
    const invalid = formErrors(loanInputSchema, input)
    setErrors(invalid ?? {})
    setError(null)
    if (invalid) return
    setBusy(true)
    try {
      await onSubmit(input)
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
      <ContactPicker
        label="A quién le prestaste"
        value={contactId}
        contacts={contacts}
        onChange={setContactId}
        onCreated={reload}
        errors={errors.contactId}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField
          label={`Cuánto (${symbol})`}
          name="amountCents"
          inputMode="decimal"
          autoComplete="off"
          placeholder="0"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          errors={errors.amountCents}
        />
        <TextField
          label="Cuándo"
          name="date"
          type="date"
          value={date}
          max={today}
          onChange={(e) => setDate(e.target.value)}
          errors={errors.date}
        />
        <SelectField
          label="Salió de"
          name="accountId"
          value={accountId}
          onChange={setAccountId}
          errors={errors.accountId}
        >
          <option value="">No pasó por mis cuentas</option>
          {accountChoices(finance.accounts, accountId).map(({ id, name }) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </SelectField>
        <TextField
          label="Te lo devuelve el (opcional)"
          name="expectedReturnDate"
          type="date"
          value={expectedReturnDate}
          min={date}
          onChange={(e) => setExpectedReturnDate(e.target.value)}
          errors={errors.expectedReturnDate}
        />
      </div>
      <p className="-mt-2 text-sm text-muted-foreground">
        Prestar no es un gasto: el dinero sale de la cuenta, pero sigue siendo tuyo hasta que te lo
        devuelvan.
      </p>
      {more ? (
        <div className="grid gap-4 sm:grid-cols-3">
          <TextField
            label="Interés anual (%)"
            name="annualRateBp"
            inputMode="decimal"
            autoComplete="off"
            placeholder="0"
            value={rate}
            onChange={(e) => setRate(e.target.value)}
            errors={errors.annualRateBp}
          />
          <TextField
            label={`Cuota (${symbol})`}
            name="installmentCents"
            inputMode="decimal"
            autoComplete="off"
            placeholder="Sin cuotas"
            value={installment}
            onChange={(e) => setInstallment(e.target.value)}
            errors={errors.installmentCents}
          />
          <SelectField
            label="Te paga"
            name="paymentFrequency"
            value={frequency}
            onChange={(value) => setFrequency(value as PaymentFrequency)}
          >
            {PAYMENT_FREQUENCIES.map((value) => (
              <option key={value} value={value}>
                {FREQUENCY_LABELS[value]}
              </option>
            ))}
          </SelectField>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setMore(true)}
          className="self-start text-sm font-semibold text-link hover:underline"
        >
          Con interés o en cuotas
        </button>
      )}
      <TextField
        label="Nota (opcional)"
        name="note"
        value={note}
        maxLength={DEBT_NOTE_MAX_LENGTH}
        autoComplete="off"
        placeholder="Para qué fue, lo que acordaron…"
        onChange={(e) => setNote(e.target.value)}
        errors={errors.note}
      />
      {error && <FormAlert>{error}</FormAlert>}
      <div className="flex flex-wrap gap-2">
        <SubmitButton busy={busy} busyLabel="Guardando…">
          {submitLabel}
        </SubmitButton>
        {onCancel && (
          <button type="button" onClick={onCancel} className={secondaryButton}>
            Cancelar
          </button>
        )}
      </div>
    </form>
  )
}
