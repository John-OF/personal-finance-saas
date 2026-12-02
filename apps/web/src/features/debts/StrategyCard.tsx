import {
  monthlyEquivalentCents,
  orderDebts,
  periodInterestCents,
  simulateStrategy,
  type Debt,
  type DebtStrategy,
  type StrategyDebt,
} from '@pf/shared'
import { useMemo, useState } from 'react'
import { useMoney } from '../../lib/use-money'
import { cardClass } from './debts-context'
import { readAmount } from '../../lib/form-values'
import { monthsText, percentText } from './labels'

const STRATEGY_TEXTS: Record<DebtStrategy, { label: string; hint: string }> = {
  avalanche: {
    label: 'Avalancha',
    hint: 'Primero la de interés más alto: pagas menos interés en total.',
  },
  snowball: {
    label: 'Bola de nieve',
    hint: 'Primero la más pequeña: la primera deuda se va antes y da impulso.',
  },
}

/**
 * Which debt to attack first and what an extra payment each month changes (plan §3.5, §7.5).
 * Simulated in the browser, month by month: each debt keeps its installment and the extra goes to
 * the first in the order; when one is paid off, its installment moves to the next.
 */
export function StrategyCard({ debts }: { debts: Debt[] }) {
  const { money, locale } = useMoney()
  const [strategy, setStrategy] = useState<DebtStrategy>('avalanche')
  const [extra, setExtra] = useState('')
  const typedExtra = readAmount(extra, { required: false })
  const extraCents = 'cents' in typedExtra ? (typedExtra.cents ?? 0) : 0

  const strategyDebts = useMemo<StrategyDebt[]>(
    () =>
      debts.map((debt) => ({
        id: debt.id,
        balanceCents: debt.balanceCents,
        annualRateBp: debt.annualRateBp,
        monthlyPaymentCents: debt.installmentCents
          ? monthlyEquivalentCents(debt.installmentCents, debt.paymentFrequency)
          : 0,
      })),
    [debts],
  )
  const byId = new Map(debts.map((debt) => [debt.id, debt]))
  const ordered = orderDebts(strategyDebts, strategy)
  const now = simulateStrategy(strategyDebts, strategy, 0)
  const withExtra = extraCents > 0 ? simulateStrategy(strategyDebts, strategy, extraCents) : null

  return (
    <section className={cardClass}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <h3 className="text-lg font-bold">Por cuál empezar</h3>
        <div
          role="group"
          aria-label="Estrategia"
          className="grid grid-cols-2 gap-1 rounded-lg border border-border p-1"
        >
          {(['avalanche', 'snowball'] as const).map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={strategy === value}
              onClick={() => setStrategy(value)}
              className="h-9 rounded-md px-3 text-sm font-semibold text-muted-foreground aria-pressed:bg-foreground aria-pressed:text-background"
            >
              {STRATEGY_TEXTS[value].label}
            </button>
          ))}
        </div>
      </div>
      <p className="text-sm text-muted-foreground">{STRATEGY_TEXTS[strategy].hint}</p>
      <ol className="flex flex-col">
        {ordered.map(({ id }, index) => {
          const debt = byId.get(id)
          if (!debt) return null
          const monthlyInterest = periodInterestCents(
            debt.balanceCents,
            debt.annualRateBp,
            'monthly',
          )
          return (
            <li
              key={id}
              className="flex items-center gap-3 border-t border-dashed border-border py-2 first:border-t-0"
            >
              <span className="grid size-7 shrink-0 place-items-center rounded-full bg-muted text-sm font-bold">
                {index + 1}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-semibold">{debt.name}</span>
                <span className="block text-sm text-muted-foreground">
                  {money(debt.balanceCents)} · {percentText(debt.annualRateBp, locale)} anual
                  {monthlyInterest > 0 && ` · ${money(monthlyInterest)} de interés al mes`}
                </span>
              </span>
            </li>
          )
        })}
      </ol>
      <label className="flex flex-col gap-1 text-sm">
        ¿Cuánto más podrías pagar cada mes?
        <input
          inputMode="decimal"
          autoComplete="off"
          placeholder="0"
          value={extra}
          onChange={(e) => setExtra(e.target.value)}
          className="rounded border border-input bg-card px-3 py-2 text-base"
        />
      </label>
      <dl className="grid grid-cols-2 gap-3 text-sm">
        <Outcome title="Como vas" result={now} money={money} />
        {withExtra !== null && (
          <Outcome title={`Con ${money(extraCents)} más al mes`} result={withExtra} money={money} />
        )}
      </dl>
      {now && withExtra && now.totalInterestCents > withExtra.totalInterestCents && (
        <p className="text-sm text-success">
          Te ahorras {money(now.totalInterestCents - withExtra.totalInterestCents)} de interés y
          terminas {monthsText(now.months - withExtra.months)} antes.
        </p>
      )}
      <p className="text-xs text-muted-foreground">
        Estimado con interés mensual sobre el saldo y las cuotas pasadas a meses.
      </p>
    </section>
  )
}

function Outcome({
  title,
  result,
  money,
}: {
  title: string
  result: ReturnType<typeof simulateStrategy>
  money: (cents: number) => string
}) {
  return (
    <div className="rounded-xl bg-muted p-3">
      <dt className="text-xs tracking-wide text-muted-foreground uppercase">{title}</dt>
      {result ? (
        <dd>
          <span className="block font-bold">Sin deudas en {monthsText(result.months)}</span>
          <span className="block text-muted-foreground">
            {money(result.totalInterestCents)} de interés
          </span>
        </dd>
      ) : (
        <dd className="font-bold text-destructive">Con estos pagos no terminas</dd>
      )}
    </div>
  )
}
