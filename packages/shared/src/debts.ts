import { addDays, addMonthsToDate } from './dates'
import { FULL_PERCENT_BP } from './money'

/**
 * Debts (what the user owes, plan §3.5, §7.5) and loans (what others owe the user, plan §3.6).
 * Credit cards are accounts with a negative balance, not debts, so there is no card type here.
 */

export const DEBT_TYPES = [
  'bank_loan',
  'informal',
  'mortgage',
  'vehicle',
  'student',
  'other',
] as const
export type DebtType = (typeof DEBT_TYPES)[number]

export const PAYMENT_FREQUENCIES = ['weekly', 'biweekly', 'semimonthly', 'monthly'] as const
export type PaymentFrequency = (typeof PAYMENT_FREQUENCIES)[number]

/** Semimonthly (quincenal) is two fixed dates a month; biweekly, every 14 days (plan §7.3). */
export const PERIODS_PER_YEAR: Record<PaymentFrequency, number> = {
  weekly: 52,
  biweekly: 26,
  semimonthly: 24,
  monthly: 12,
}

/** 1000 % a year: informal debts can charge a lot, but more than this is a typo. */
export const MAX_ANNUAL_RATE_BP = 100_000

export const DEBT_NAME_MAX_LENGTH = 40
export const CONTACT_NAME_MAX_LENGTH = 60
export const CONTACT_NOTE_MAX_LENGTH = 120
export const DEBT_NOTE_MAX_LENGTH = 200
export const ADJUSTMENT_REASON_MAX_LENGTH = 80

/** Simulations stop here: a debt that takes longer is, for planning, one that never ends. */
const MAX_PAYOFF_YEARS = 100

/**
 * The date `periods` payments after `date`. A semimonthly period is half a month: two of them are
 * one calendar month, one adds 15 days (an estimate; the user can correct the next date).
 */
export function addPaymentPeriods(date: string, frequency: PaymentFrequency, periods: number) {
  switch (frequency) {
    case 'weekly':
      return addDays(date, 7 * periods)
    case 'biweekly':
      return addDays(date, 14 * periods)
    case 'monthly':
      return addMonthsToDate(date, periods)
    case 'semimonthly': {
      const months = Math.floor(periods / 2)
      const shifted = addMonthsToDate(date, months)
      return periods % 2 === 0 ? shifted : addDays(shifted, 15)
    }
  }
}

/** Interest one period adds to a balance, rounded half up to the cent. */
export function periodInterestCents(
  balanceCents: number,
  annualRateBp: number,
  frequency: PaymentFrequency,
) {
  if (balanceCents <= 0 || annualRateBp <= 0) return 0
  return Math.round((balanceCents * annualRateBp) / FULL_PERCENT_BP / PERIODS_PER_YEAR[frequency])
}

/** An installment over a year, spread over 12 months: the monthly equivalent (plan §7.3). */
export function monthlyEquivalentCents(installmentCents: number, frequency: PaymentFrequency) {
  return Math.round((installmentCents * PERIODS_PER_YEAR[frequency]) / 12)
}

export interface DebtTerms {
  balanceCents: number
  annualRateBp: number
  /** Null when the debt has no fixed installment. */
  installmentCents: number | null
  frequency: PaymentFrequency
}

/** Whether the installment pays more than the interest, so the balance goes down (plan §3.5). */
export function coversInterest({
  balanceCents,
  annualRateBp,
  installmentCents,
  frequency,
}: DebtTerms) {
  if (installmentCents === null) return true
  return installmentCents > periodInterestCents(balanceCents, annualRateBp, frequency)
}

export interface Payoff {
  /** Installments left, the last one possibly smaller. */
  payments: number
  /** Interest those installments pay. */
  totalInterestCents: number
  lastPaymentCents: number
}

/**
 * How the debt ends paying the installment every period (plan §7.5): each period adds its
 * interest and then the installment comes off. Null when it never ends: no installment, one that
 * does not cover the interest, or more than a hundred years. Simulated to the cent, so it agrees
 * with the amortization formula of the prototype, n = ⌈ln(P / (P − r·S)) / ln(1 + r)⌉.
 */
export function payoff(terms: DebtTerms): Payoff | null {
  const { annualRateBp, installmentCents, frequency } = terms
  let balance = terms.balanceCents
  if (balance <= 0) return { payments: 0, totalInterestCents: 0, lastPaymentCents: 0 }
  if (installmentCents === null || installmentCents <= 0 || !coversInterest(terms)) return null

  let totalInterestCents = 0
  const limit = MAX_PAYOFF_YEARS * PERIODS_PER_YEAR[frequency]
  for (let payments = 1; payments <= limit; payments++) {
    const interest = periodInterestCents(balance, annualRateBp, frequency)
    totalInterestCents += interest
    balance += interest
    const paid = Math.min(installmentCents, balance)
    balance -= paid
    if (balance <= 0) return { payments, totalInterestCents, lastPaymentCents: paid }
  }
  return null
}

/** The date of the last installment, counting from the next one; null if it never ends. */
export function payoffDate(nextPaymentDate: string, frequency: PaymentFrequency, payments: number) {
  return payments <= 0 ? null : addPaymentPeriods(nextPaymentDate, frequency, payments - 1)
}

export const DEBT_STATUSES = ['active', 'paid', 'archived'] as const
export type DebtStatus = (typeof DEBT_STATUSES)[number]

/** Archived hides it; otherwise it is paid once nothing is owed. */
export const debtStatus = (balanceCents: number, archived: boolean): DebtStatus =>
  archived ? 'archived' : balanceCents <= 0 ? 'paid' : 'active'

// Strategies (plan §7.5). They run in the browser: the server does not spend CPU on them.

export const DEBT_STRATEGIES = ['avalanche', 'snowball'] as const
export type DebtStrategy = (typeof DEBT_STRATEGIES)[number]

export interface StrategyDebt {
  id: string
  balanceCents: number
  annualRateBp: number
  /** What is paid on it each month without any extra (the installment's monthly equivalent). */
  monthlyPaymentCents: number
}

/**
 * The order to attack the debts in. Avalanche: highest interest first (pays the least interest).
 * Snowball: smallest balance first (the first win comes soonest).
 */
export function orderDebts<T extends Pick<StrategyDebt, 'balanceCents' | 'annualRateBp'>>(
  debts: readonly T[],
  strategy: DebtStrategy,
): T[] {
  return [...debts].sort((a, b) =>
    strategy === 'avalanche'
      ? b.annualRateBp - a.annualRateBp || a.balanceCents - b.balanceCents
      : a.balanceCents - b.balanceCents || b.annualRateBp - a.annualRateBp,
  )
}

export interface StrategyResult {
  /** Months until the last debt is paid. */
  months: number
  totalInterestCents: number
  /** Month in which each debt is paid off, by id. */
  paidOffInMonth: Record<string, number>
}

/**
 * Pays the debts month by month (plan §7.5): every debt gets its usual payment and the extra goes
 * to the first one in the strategy's order; when a debt is paid off, its payment joins the extra,
 * so the budget stays the same until the end. Monthly interest is the annual rate over 12. Null
 * when the budget never pays them off (within a hundred years).
 */
export function simulateStrategy(
  debts: readonly StrategyDebt[],
  strategy: DebtStrategy,
  extraMonthlyCents: number,
): StrategyResult | null {
  const ordered = orderDebts(
    debts.filter(({ balanceCents }) => balanceCents > 0),
    strategy,
  ).map((debt) => ({ ...debt, balance: debt.balanceCents }))
  const budget =
    ordered.reduce((sum, { monthlyPaymentCents }) => sum + monthlyPaymentCents, 0) +
    Math.max(0, extraMonthlyCents)
  const paidOffInMonth: Record<string, number> = {}
  let totalInterestCents = 0
  if (ordered.length === 0) return { months: 0, totalInterestCents, paidOffInMonth }

  for (let month = 1; month <= MAX_PAYOFF_YEARS * 12; month++) {
    for (const debt of ordered) {
      if (debt.balance <= 0) continue
      const interest = periodInterestCents(debt.balance, debt.annualRateBp, 'monthly')
      debt.balance += interest
      totalInterestCents += interest
    }
    let left = budget
    // The usual payments first, then whatever is left in the strategy's order.
    for (const debt of ordered) {
      const paid = Math.min(debt.monthlyPaymentCents, debt.balance, left)
      debt.balance -= paid
      left -= paid
    }
    for (const debt of ordered) {
      const paid = Math.min(debt.balance, left)
      debt.balance -= paid
      left -= paid
    }
    for (const debt of ordered) {
      if (debt.balance <= 0 && paidOffInMonth[debt.id] === undefined) {
        paidOffInMonth[debt.id] = month
      }
    }
    if (ordered.every(({ balance }) => balance <= 0)) {
      return { months: month, totalInterestCents, paidOffInMonth }
    }
  }
  return null
}

// Loans

export const LOAN_STATUSES = ['active', 'collected', 'written_off'] as const
export type LoanStatus = (typeof LOAN_STATUSES)[number]

/** Written off (incobrable) wins; otherwise it is collected once nothing is owed. */
export const loanStatus = (balanceCents: number, writtenOff: boolean): LoanStatus =>
  writtenOff ? 'written_off' : balanceCents <= 0 ? 'collected' : 'active'

/** Still owed and past the date it should have come back. */
export function isLoanOverdue(
  loan: { balanceCents: number; writtenOff: boolean; expectedReturnDate: string | null },
  today: string,
) {
  return (
    loanStatus(loan.balanceCents, loan.writtenOff) === 'active' &&
    loan.expectedReturnDate !== null &&
    loan.expectedReturnDate < today
  )
}

// Contacts

/**
 * A phone in international format, `+593991234567`, from what the user typed: spaces, dashes,
 * dots and parentheses are ignored and `00` counts as `+`. Null without the country code (a
 * local number such as 099 123 4567), which WhatsApp links cannot use.
 */
export function normalizePhone(raw: string): string | null {
  const compact = raw.replace(/[\s\-.()]/g, '').replace(/^00/, '+')
  return /^\+[1-9]\d{7,14}$/.test(compact) ? compact : null
}

/** A `wa.me` link that opens WhatsApp with the text ready to send (plan §3.6); free. */
export function whatsappUrl(phone: string, text: string) {
  return `https://wa.me/${phone.replace(/^\+/, '')}?text=${encodeURIComponent(text)}`
}
