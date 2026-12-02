import {
  DEBT_NAME_MAX_LENGTH,
  DEBT_NOTE_MAX_LENGTH,
  DEBT_TYPES,
  debtInputSchema,
  formErrors,
  PAYMENT_FREQUENCIES,
  type Debt,
  type DebtInput,
  type DebtType,
  type PaymentFrequency,
} from '@pf/shared'
import { useState, type FormEvent } from 'react'
import { FormAlert, SelectField, SubmitButton, TextField } from '../../components/ui/form'
import { amountText } from '../../lib/labels'
import { useMoney } from '../../lib/use-money'
import { describeFailure, type FieldErrors } from '../auth/submit'
import { secondaryButton, useDebts } from './debts-context'
import { accountChoices, readAmount, readRate } from '../../lib/form-values'
import { ContactPicker } from './fields'
import { DEBT_TYPE_LABELS, FREQUENCY_LABELS, rateText } from './labels'

/**
 * Creates a debt or edits one (plan §3.5). The money borrowed can be recorded in an account, where
 * it adds to the balance without counting as income.
 */
export function DebtForm({
  debt,
  submitLabel,
  onSubmit,
  onCancel,
}: {
  debt?: Debt
  submitLabel: string
  onSubmit: (input: DebtInput) => Promise<void>
  onCancel?: () => void
}) {
  const { contacts, finance, today, reload } = useDebts()
  const { symbol, locale } = useMoney()
  const [name, setName] = useState(debt?.name ?? '')
  const [type, setType] = useState<DebtType>(debt?.type ?? 'bank_loan')
  const [contactId, setContactId] = useState(debt?.contactId ?? '')
  const [balance, setBalance] = useState(debt ? amountText(debt.openingBalanceCents, locale) : '')
  const [openingDate, setOpeningDate] = useState(debt?.openingDate ?? today)
  const [rate, setRate] = useState(debt ? rateText(debt.annualRateBp, locale) : '')
  const [installment, setInstallment] = useState(
    debt?.installmentCents ? amountText(debt.installmentCents, locale) : '',
  )
  const [frequency, setFrequency] = useState<PaymentFrequency>(debt?.paymentFrequency ?? 'monthly')
  const [nextPaymentDate, setNextPaymentDate] = useState(debt?.nextPaymentDate ?? '')
  const [accountId, setAccountId] = useState(debt?.disbursementAccountId ?? '')
  const [note, setNote] = useState(debt?.note ?? '')
  const [errors, setErrors] = useState<FieldErrors>({})
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const opening = readAmount(balance, { required: true })
    const installmentCents = readAmount(installment, { required: false })
    const annualRate = readRate(rate)
    const typed: FieldErrors = {}
    if ('error' in opening) typed.openingBalanceCents = [opening.error]
    if ('error' in installmentCents) typed.installmentCents = [installmentCents.error]
    if ('error' in annualRate) typed.annualRateBp = [annualRate.error]
    if ('error' in opening || 'error' in installmentCents || 'error' in annualRate) {
      setErrors(typed)
      return
    }
    const input: DebtInput = {
      name: name.trim(),
      type,
      contactId: contactId || null,
      openingBalanceCents: opening.cents ?? 0,
      openingDate,
      annualRateBp: annualRate.bp,
      installmentCents: installmentCents.cents,
      paymentFrequency: frequency,
      nextPaymentDate: nextPaymentDate || null,
      note: note.trim(),
      disbursementAccountId: accountId || null,
    }
    const invalid = formErrors(debtInputSchema, input)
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
      <TextField
        label="Nombre"
        name="name"
        value={name}
        maxLength={DEBT_NAME_MAX_LENGTH}
        autoComplete="off"
        placeholder="Préstamo del auto, lo que le debo a mamá…"
        onChange={(e) => setName(e.target.value)}
        errors={errors.name}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <SelectField
          label="Tipo"
          name="type"
          value={type}
          onChange={(value) => setType(value as DebtType)}
          errors={errors.type}
        >
          {DEBT_TYPES.map((value) => (
            <option key={value} value={value}>
              {DEBT_TYPE_LABELS[value]}
            </option>
          ))}
        </SelectField>
        <ContactPicker
          label="A quién le debes"
          value={contactId}
          contacts={contacts}
          noneLabel="No lo anoto"
          onChange={setContactId}
          onCreated={reload}
          errors={errors.contactId}
        />
      </div>
      <p className="-mt-2 text-sm text-muted-foreground">
        ¿Una tarjeta de crédito? Anótala como cuenta de tipo tarjeta: lo que debes ya resta de tu
        patrimonio y pagarla es una transferencia.
      </p>
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField
          label={debt ? `Lo que debías al inicio (${symbol})` : `Lo que debes hoy (${symbol})`}
          name="openingBalanceCents"
          inputMode="decimal"
          autoComplete="off"
          placeholder="0"
          value={balance}
          onChange={(e) => setBalance(e.target.value)}
          errors={errors.openingBalanceCents}
        />
        <TextField
          label="Desde"
          name="openingDate"
          type="date"
          value={openingDate}
          max={today}
          onChange={(e) => setOpeningDate(e.target.value)}
          errors={errors.openingDate}
        />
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
          label={`Cuota (${symbol}, opcional)`}
          name="installmentCents"
          inputMode="decimal"
          autoComplete="off"
          placeholder="Sin cuota fija"
          value={installment}
          onChange={(e) => setInstallment(e.target.value)}
          errors={errors.installmentCents}
        />
        <SelectField
          label="Pagas"
          name="paymentFrequency"
          value={frequency}
          onChange={(value) => setFrequency(value as PaymentFrequency)}
          errors={errors.paymentFrequency}
        >
          {PAYMENT_FREQUENCIES.map((value) => (
            <option key={value} value={value}>
              {FREQUENCY_LABELS[value]}
            </option>
          ))}
        </SelectField>
        <TextField
          label="Próximo pago (opcional)"
          name="nextPaymentDate"
          type="date"
          value={nextPaymentDate}
          onChange={(e) => setNextPaymentDate(e.target.value)}
          errors={errors.nextPaymentDate}
        />
      </div>
      <SelectField
        label="¿Recibiste ese dinero en una cuenta?"
        name="disbursementAccountId"
        value={accountId}
        onChange={setAccountId}
        errors={errors.disbursementAccountId}
      >
        <option value="">No, no pasó por mis cuentas</option>
        {accountChoices(finance.accounts, accountId).map(({ id, name: accountName }) => (
          <option key={id} value={id}>
            Sí, entró en {accountName}
          </option>
        ))}
      </SelectField>
      <p className="-mt-2 text-sm text-muted-foreground">
        Si entró en una cuenta, se suma a su saldo sin contar como ingreso. Si es una deuda vieja o
        una compra a crédito, deja «No».
      </p>
      <TextField
        label="Nota (opcional)"
        name="note"
        value={note}
        maxLength={DEBT_NOTE_MAX_LENGTH}
        autoComplete="off"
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
