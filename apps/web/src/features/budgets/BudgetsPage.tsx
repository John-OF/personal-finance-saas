import {
  budgetStatus,
  budgetUsedBp,
  monthOf,
  type Budget,
  type BudgetsResponse,
  type BudgetStatus,
  type Category,
} from '@pf/shared'
import { ChevronDown } from 'lucide-react'
import { useCallback, useMemo, useState, type FormEvent } from 'react'
import { useMe } from '../../app/me-context'
import { FormAlert, SelectField, SubmitButton, TextField } from '../../components/ui/form'
import { LoadError } from '../../components/ui/load-error'
import { addButton, cardClass, dangerButton, secondaryButton } from '../../components/ui/styles'
import { useToast } from '../../components/ui/toast-context'
import { readAmount } from '../../lib/form-values'
import { amountText, monthLabel } from '../../lib/labels'
import { useLoad } from '../../lib/use-load'
import { useMoney } from '../../lib/use-money'
import { useToday } from '../../lib/use-today'
import { describeFailure, type FieldErrors } from '../auth/submit'
import { financeApi } from '../finances/api'
import { MonthNav } from '../finances/MonthNav'
import { byId } from '../finances/use-finance-data'
import { budgetsApi } from './api'

const BAR_CLASSES: Record<BudgetStatus, string> = {
  ok: 'bg-success',
  warning: 'bg-warning',
  over: 'bg-destructive',
}

/** /budgets: a monthly cap per expense category, with what was spent against it (plan §3.10). */
export function BudgetsPage() {
  const today = useToday(useMe().me.profile.timezone)
  const currentMonth = monthOf(today)
  const [month, setMonth] = useState(currentMonth)
  const budgets = useLoad(useCallback(() => budgetsApi.budgets(month), [month]))
  const categories = useLoad(useCallback(() => financeApi.categories(), []))

  const error = budgets.error ?? categories.error
  if (error) {
    return (
      <LoadError
        message={error}
        onRetry={() => {
          budgets.reload()
          categories.reload()
        }}
      />
    )
  }
  return (
    <div className="flex flex-col gap-4">
      <h2 className="text-2xl">Presupuestos</h2>
      <MonthNav month={month} currentMonth={currentMonth} onChange={setMonth} />
      {budgets.data && categories.data ? (
        <MonthBudgets
          key={month}
          data={budgets.data}
          categories={categories.data.categories}
          onChange={budgets.reload}
        />
      ) : (
        <p className="text-muted-foreground">Cargando…</p>
      )}
    </div>
  )
}

function MonthBudgets({
  data,
  categories,
  onChange,
}: {
  data: BudgetsResponse
  categories: Category[]
  onChange: () => void
}) {
  const { money } = useMoney()
  const [open, setOpen] = useState<string | null>(null)
  const [adding, setAdding] = useState<string | null>(null)
  const byCategory = useMemo(() => byId(categories), [categories])
  const { month, budgets, unbudgeted } = data
  const budgeted = budgets.reduce((sum, { amountCents }) => sum + amountCents, 0)
  const spent = budgets.reduce((sum, { spentCents }) => sum + spentCents, 0)
  const withBudget = new Set(budgets.map(({ categoryId }) => categoryId))
  const free = categories.filter(
    ({ kind, archived, id }) => kind === 'expense' && !archived && !withBudget.has(id),
  )
  const nameOf = (categoryId: string) => byCategory.get(categoryId)?.name ?? 'Sin categoría'

  return (
    <>
      {budgets.length > 0 && (
        <section className={cardClass}>
          <div className="flex items-end justify-between gap-3">
            <span>
              <span className="block text-xs tracking-wide text-muted-foreground uppercase">
                Gastado
              </span>
              <span className="font-heading text-2xl font-bold tabular-nums">{money(spent)}</span>
            </span>
            <span className="text-right text-sm text-muted-foreground">
              de {money(budgeted)} presupuestados
              <br />
              {spent <= budgeted
                ? `quedan ${money(budgeted - spent)}`
                : `te pasaste por ${money(spent - budgeted)}`}
            </span>
          </div>
          <Bar spentCents={spent} budgetCents={budgeted} />
        </section>
      )}

      <section className="flex flex-col gap-2">
        {budgets.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-border p-5 text-center text-muted-foreground">
            Sin presupuestos en {monthLabel(`${month}-01`).toLowerCase()}. Ponle un tope a una
            categoría y te avisaremos al llegar al 80 % y al 100 %.
          </p>
        ) : (
          <ul className="overflow-hidden rounded-2xl border border-border bg-card">
            {budgets.map((budget) => (
              <BudgetRow
                key={budget.categoryId}
                budget={budget}
                name={nameOf(budget.categoryId)}
                month={month}
                open={open === budget.categoryId}
                onToggle={() => setOpen(open === budget.categoryId ? null : budget.categoryId)}
                onSaved={() => {
                  setOpen(null)
                  onChange()
                }}
              />
            ))}
          </ul>
        )}
        {adding !== null ? (
          <section className={cardClass}>
            <h3 className="text-lg font-bold">Nuevo presupuesto</h3>
            <BudgetForm
              month={month}
              categories={free}
              categoryId={adding}
              onCancel={() => setAdding(null)}
              onSaved={() => {
                setAdding(null)
                onChange()
              }}
            />
          </section>
        ) : (
          free.length > 0 && (
            <button type="button" onClick={() => setAdding('')} className={addButton}>
              Agregar un presupuesto
            </button>
          )
        )}
      </section>

      {unbudgeted.length > 0 && (
        <section className="flex flex-col gap-2">
          <h3 className="mt-2 text-lg font-bold">Gastos sin presupuesto</h3>
          <ul className="overflow-hidden rounded-2xl border border-border bg-card">
            {unbudgeted.map(({ categoryId, spentCents }) => (
              <li
                key={categoryId}
                className="flex min-h-12 items-center gap-3 border-t border-dashed border-border px-4 py-2 first:border-t-0"
              >
                <span className="min-w-0 flex-1 truncate">{nameOf(categoryId)}</span>
                <span className="font-bold tabular-nums">{money(spentCents)}</span>
                {free.some(({ id }) => id === categoryId) && (
                  <button
                    type="button"
                    onClick={() => setAdding(categoryId)}
                    className="text-sm font-semibold text-link hover:underline"
                  >
                    Ponerle tope
                  </button>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  )
}

function Bar({ spentCents, budgetCents }: { spentCents: number; budgetCents: number }) {
  const used = Math.min(1, budgetUsedBp(spentCents, budgetCents) / 10_000)
  return (
    <span className="h-2 overflow-hidden rounded-full bg-muted" aria-hidden>
      <span
        className={`block h-full rounded-full ${BAR_CLASSES[budgetStatus(spentCents, budgetCents)]}`}
        style={{ width: `${used * 100}%` }}
      />
    </span>
  )
}

function BudgetRow({
  budget,
  name,
  month,
  open,
  onToggle,
  onSaved,
}: {
  budget: Budget
  name: string
  month: string
  open: boolean
  onToggle: () => void
  onSaved: () => void
}) {
  const { money } = useMoney()
  const { amountCents, spentCents } = budget
  const status = budgetStatus(spentCents, amountCents)
  // Floored, like the warnings: 79,9 % is not yet 80 %.
  const percent = Math.floor(budgetUsedBp(spentCents, amountCents) / 100)
  const left = amountCents - spentCents
  return (
    <li className="border-t border-dashed border-border first:border-t-0">
      <button
        type="button"
        aria-expanded={open}
        onClick={onToggle}
        className="flex w-full flex-col gap-2 px-4 py-3 text-left"
      >
        <span className="flex items-center gap-3">
          <span className="min-w-0 flex-1 truncate font-semibold">{name}</span>
          <span className="text-sm tabular-nums">
            <b>{money(spentCents)}</b> de {money(amountCents)}
          </span>
          <ChevronDown
            aria-hidden
            className={`size-[18px] shrink-0 text-muted-foreground transition-transform ${open ? 'rotate-180' : ''}`}
          />
        </span>
        <Bar spentCents={spentCents} budgetCents={amountCents} />
        <span
          className={`text-sm ${
            status === 'over'
              ? 'font-semibold text-destructive'
              : status === 'warning'
                ? 'font-semibold text-warning'
                : 'text-muted-foreground'
          }`}
        >
          {percent} % · {left >= 0 ? `quedan ${money(left)}` : `te pasaste por ${money(-left)}`}
        </span>
      </button>
      {open && (
        <div className="px-4 pb-4">
          <BudgetForm
            month={month}
            categoryId={budget.categoryId}
            budget={budget}
            onCancel={onToggle}
            onSaved={onSaved}
          />
        </div>
      )}
    </li>
  )
}

/**
 * Sets a category's budget from the month on (a new one, or a change); the months before keep
 * theirs. An existing one can also be removed from the month on.
 */
function BudgetForm({
  month,
  categoryId: initialCategory,
  categories,
  budget,
  onCancel,
  onSaved,
}: {
  month: string
  categoryId: string
  /** To choose from, for a new one. */
  categories?: Category[]
  budget?: Budget
  onCancel: () => void
  onSaved: () => void
}) {
  const { symbol, locale, money } = useMoney()
  const toast = useToast()
  const [categoryId, setCategoryId] = useState(initialCategory || categories?.[0]?.id || '')
  const [amount, setAmount] = useState(budget ? amountText(budget.amountCents, locale) : '')
  const [errors, setErrors] = useState<FieldErrors>({})
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const from = monthLabel(`${month}-01`).toLowerCase()

  async function save(amountCents: number | null) {
    setErrors({})
    setError(null)
    setBusy(true)
    try {
      await budgetsApi.setBudget(categoryId, { month, amountCents })
      toast(
        amountCents === null
          ? `Presupuesto quitado desde ${from}`
          : `Presupuesto de ${money(amountCents)} desde ${from}`,
      )
      onSaved()
    } catch (err) {
      const failure = describeFailure(err)
      setErrors(failure.fields)
      setError(failure.message)
    } finally {
      setBusy(false)
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const typed = readAmount(amount, { required: true })
    if ('error' in typed) {
      setErrors({ amountCents: [typed.error] })
      return
    }
    void save(typed.cents ?? null)
  }

  return (
    <form noValidate onSubmit={submit} className="flex flex-col gap-3">
      <div className="grid gap-3 sm:grid-cols-2">
        {categories && (
          <SelectField
            label="Categoría"
            name="categoryId"
            value={categoryId}
            onChange={setCategoryId}
            errors={errors.categoryId}
          >
            {categories.map(({ id, name }) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </SelectField>
        )}
        <TextField
          label={`Tope al mes (${symbol})`}
          name="amountCents"
          inputMode="decimal"
          autoComplete="off"
          placeholder="0"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          errors={errors.amountCents}
        />
      </div>
      <p className="text-sm text-muted-foreground">
        Vale desde {from} en adelante; los meses anteriores no cambian.
      </p>
      {error && <FormAlert>{error}</FormAlert>}
      <div className="flex flex-wrap gap-2">
        <SubmitButton busy={busy} busyLabel="Guardando…">
          {budget ? 'Guardar' : 'Poner el tope'}
        </SubmitButton>
        <button type="button" onClick={onCancel} className={secondaryButton}>
          Cancelar
        </button>
        {budget && (
          <button
            type="button"
            disabled={busy}
            onClick={() => void save(null)}
            className={dangerButton}
          >
            Quitar desde {from}
          </button>
        )}
      </div>
    </form>
  )
}
