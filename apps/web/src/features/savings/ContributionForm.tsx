import { TRANSACTION_NOTE_MAX_LENGTH, type Account, type GoalContributionInput } from '@pf/shared'
import { useState, type FormEvent } from 'react'
import { FormAlert, SelectField, SubmitButton, TextField } from '../../components/ui/form'
import { secondaryButton } from '../../components/ui/styles'
import { accountChoices, readAmount } from '../../lib/form-values'
import { amountText } from '../../lib/labels'
import { useMoney } from '../../lib/use-money'
import { describeFailure, type FieldErrors } from '../auth/submit'

export interface ContributionDraft {
  /** Null for a new one. */
  id: string | null
  direction: 'in' | 'out'
  amountCents: number | null
  date: string
  accountId: string | null
  note: string
}

/**
 * Money put into a goal or taken out of it. When the goal keeps its money in an account, it can
 * move too: from another account into the goal's, or back.
 */
export function ContributionForm({
  draft,
  goalAccount,
  accounts,
  today,
  onSubmit,
  onCancel,
}: {
  draft: ContributionDraft
  goalAccount: Account | undefined
  accounts: Account[]
  today: string
  onSubmit: (input: GoalContributionInput) => Promise<void>
  onCancel: () => void
}) {
  const { symbol, locale } = useMoney()
  const [direction, setDirection] = useState(draft.direction)
  const [amount, setAmount] = useState(
    draft.amountCents ? amountText(draft.amountCents, locale) : '',
  )
  const [date, setDate] = useState(draft.date)
  const [accountId, setAccountId] = useState(draft.accountId ?? '')
  const [note, setNote] = useState(draft.note)
  const [errors, setErrors] = useState<FieldErrors>({})
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const others = accountChoices(accounts, accountId).filter(({ id }) => id !== goalAccount?.id)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const typed = readAmount(amount, { required: true })
    if ('error' in typed) {
      setErrors({ amountCents: [typed.error] })
      return
    }
    setErrors({})
    setError(null)
    setBusy(true)
    try {
      const cents = typed.cents ?? 0
      await onSubmit({
        date,
        amountCents: direction === 'in' ? cents : -cents,
        note: note.trim(),
        accountId: accountId || null,
      })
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
      <div
        role="group"
        aria-label="Aporte o retiro"
        className="grid grid-cols-2 gap-1 rounded-xl border border-border p-1"
      >
        {(
          [
            ['in', 'Aporto'],
            ['out', 'Saco'],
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
          placeholder="0"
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
      {goalAccount ? (
        <SelectField
          label={
            direction === 'in'
              ? `¿Pasas el dinero a ${goalAccount.name}?`
              : `¿Sacas el dinero de ${goalAccount.name}?`
          }
          name="accountId"
          value={accountId}
          onChange={setAccountId}
          errors={errors.accountId}
        >
          <option value="">No, ya está ahí (solo lo aparto)</option>
          {others.map(({ id, name }) => (
            <option key={id} value={id}>
              {direction === 'in' ? `Sí, desde ${name}` : `Sí, a ${name}`}
            </option>
          ))}
        </SelectField>
      ) : (
        errors.accountId && <FormAlert>{errors.accountId[0]}</FormAlert>
      )}
      <TextField
        label="Nota (opcional)"
        name="note"
        value={note}
        maxLength={TRANSACTION_NOTE_MAX_LENGTH}
        autoComplete="off"
        onChange={(e) => setNote(e.target.value)}
        errors={errors.note}
      />
      {error && <FormAlert>{error}</FormAlert>}
      <div className="flex flex-wrap gap-2">
        <SubmitButton busy={busy} busyLabel="Guardando…">
          {draft.id ? 'Guardar' : direction === 'in' ? 'Anotar el aporte' : 'Anotar el retiro'}
        </SubmitButton>
        <button type="button" onClick={onCancel} className={secondaryButton}>
          Cancelar
        </button>
      </div>
    </form>
  )
}
