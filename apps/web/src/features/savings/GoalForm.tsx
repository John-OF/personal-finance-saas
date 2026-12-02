import {
  EMERGENCY_MONTHS_MAX,
  EMERGENCY_MONTHS_MIN,
  GOAL_NAME_MAX_LENGTH,
  type Account,
  type Goal,
  type GoalType,
} from '@pf/shared'
import { useState, type FormEvent } from 'react'
import { FormAlert, SelectField, SubmitButton, TextField } from '../../components/ui/form'
import { secondaryButton } from '../../components/ui/styles'
import { accountChoices, readAmount } from '../../lib/form-values'
import { amountText } from '../../lib/labels'
import { useMoney } from '../../lib/use-money'
import { describeFailure, type FieldErrors } from '../auth/submit'

/** What the form collects; the page turns it into a new goal or a change. */
export interface GoalValues {
  name: string
  targetCents: number | null
  emergencyMonths: number | null
  targetDate: string | null
  accountId: string | null
  initialSavedCents: number
}

const MONTH_CHOICES = Array.from(
  { length: EMERGENCY_MONTHS_MAX - EMERGENCY_MONTHS_MIN + 1 },
  (_, index) => EMERGENCY_MONTHS_MIN + index,
)

/** A new goal or the emergency fund, or the changes to one (plan §3.9). */
export function GoalForm({
  type,
  goal,
  accounts,
  averageSpendingCents,
  today,
  submitLabel,
  onSubmit,
  onCancel,
}: {
  type: GoalType
  goal?: Goal
  accounts: Account[]
  averageSpendingCents: number | null
  today: string
  submitLabel: string
  onSubmit: (values: GoalValues) => Promise<void>
  onCancel: () => void
}) {
  const { money, symbol, locale } = useMoney()
  const emergency = type === 'emergency_fund'
  const [name, setName] = useState(goal?.name ?? (emergency ? 'Fondo de emergencia' : ''))
  const [target, setTarget] = useState(
    goal?.targetCents ? amountText(goal.targetCents, locale) : '',
  )
  const [months, setMonths] = useState(String(goal?.emergencyMonths ?? EMERGENCY_MONTHS_MIN))
  const [targetDate, setTargetDate] = useState(goal?.targetDate ?? '')
  const [initial, setInitial] = useState(
    goal?.initialSavedCents ? amountText(goal.initialSavedCents, locale) : '',
  )
  const [accountId, setAccountId] = useState(goal?.accountId ?? '')
  const [errors, setErrors] = useState<FieldErrors>({})
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const typedTarget = readAmount(target, { required: !emergency })
    const typedInitial = readAmount(initial, { required: false })
    const typed: FieldErrors = {}
    if (!emergency && 'error' in typedTarget) typed.targetCents = [typedTarget.error]
    if ('error' in typedInitial) typed.initialSavedCents = [typedInitial.error]
    if (!name.trim()) typed.name = ['Ponle un nombre.']
    if (Object.keys(typed).length > 0) {
      setErrors(typed)
      return
    }
    setErrors({})
    setError(null)
    setBusy(true)
    try {
      await onSubmit({
        name: name.trim(),
        targetCents: emergency || 'error' in typedTarget ? null : (typedTarget.cents ?? null),
        emergencyMonths: emergency ? Number(months) : null,
        targetDate: targetDate || null,
        accountId: accountId || null,
        initialSavedCents: 'error' in typedInitial ? 0 : (typedInitial.cents ?? 0),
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
      <TextField
        label="Nombre"
        name="name"
        value={name}
        maxLength={GOAL_NAME_MAX_LENGTH}
        autoComplete="off"
        placeholder="Viaje, laptop, moto…"
        onChange={(e) => setName(e.target.value)}
        errors={errors.name}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        {emergency ? (
          <SelectField
            label="Meses de gasto que quieres cubrir"
            name="emergencyMonths"
            value={months}
            onChange={setMonths}
            errors={errors.emergencyMonths}
          >
            {MONTH_CHOICES.map((value) => (
              <option key={value} value={value}>
                {value} meses
                {averageSpendingCents ? ` (${money(averageSpendingCents * value)})` : ''}
              </option>
            ))}
          </SelectField>
        ) : (
          <TextField
            label={`Cuánto necesitas (${symbol})`}
            name="targetCents"
            inputMode="decimal"
            autoComplete="off"
            placeholder="0"
            value={target}
            onChange={(e) => setTarget(e.target.value)}
            errors={errors.targetCents}
          />
        )}
        <TextField
          label={`Ya tienes (${symbol})`}
          name="initialSavedCents"
          inputMode="decimal"
          autoComplete="off"
          placeholder="0"
          value={initial}
          onChange={(e) => setInitial(e.target.value)}
          errors={errors.initialSavedCents}
        />
        <TextField
          label="Para cuándo (opcional)"
          name="targetDate"
          type="date"
          value={targetDate}
          min={today}
          onChange={(e) => setTargetDate(e.target.value)}
          errors={errors.targetDate}
        />
        <SelectField
          label="Dónde guardas este dinero"
          name="accountId"
          value={accountId}
          onChange={setAccountId}
          errors={errors.accountId}
        >
          <option value="">En ninguna cuenta en particular</option>
          {accountChoices(accounts, accountId).map(({ id, name: accountName }) => (
            <option key={id} value={id}>
              {accountName}
            </option>
          ))}
        </SelectField>
      </div>
      <p className="-mt-2 text-sm text-muted-foreground">
        {emergency
          ? 'Es el dinero para un imprevisto: perder el trabajo, una emergencia médica, un arreglo urgente. '
          : ''}
        Con una cuenta, cada aporte puede mover el dinero hasta ella; sin cuenta, los aportes solo
        llevan la cuenta de lo que apartas.
      </p>
      {error && <FormAlert>{error}</FormAlert>}
      <div className="flex flex-wrap gap-2">
        <SubmitButton busy={busy} busyLabel="Guardando…">
          {submitLabel}
        </SubmitButton>
        <button type="button" onClick={onCancel} className={secondaryButton}>
          Cancelar
        </button>
      </div>
    </form>
  )
}
