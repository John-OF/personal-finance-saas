import { addMonthsToDate, daysBetween, monthOf } from './dates'
import { FULL_PERCENT_BP } from './money'

/** Savings goals, the emergency fund and monthly budgets (plan §3.8, §3.9, §3.10, §7.6). */

/** A goal of the user's own, or the emergency fund, whose target follows the spending. */
export const GOAL_TYPES = ['custom', 'emergency_fund'] as const
export type GoalType = (typeof GOAL_TYPES)[number]

export const GOAL_NAME_MAX_LENGTH = 40

/** Months of spending the emergency fund covers: the usual advice is 3 to 6 (plan §3.8). */
export const EMERGENCY_MONTHS_MIN = 3
export const EMERGENCY_MONTHS_MAX = 6
/** Complete months the average monthly spending is taken over (plan §7.6). */
export const SPENDING_AVERAGE_MONTHS = 3

/** Days of contributions the current pace looks at. */
export const PACE_WINDOW_DAYS = 90
const DAYS_PER_MONTH = 30.44

export const GOAL_STATUSES = ['active', 'achieved', 'archived'] as const
export type GoalStatus = (typeof GOAL_STATUSES)[number]

/** Achieved once the saved money reaches the target (the emergency fund's moves with spending). */
export function goalStatus(
  savedCents: number,
  targetCents: number | null,
  archived: boolean,
): GoalStatus {
  if (archived) return 'archived'
  return targetCents !== null && savedCents >= targetCents ? 'achieved' : 'active'
}

/** Share of the target saved, between 0 and 1; 0 without a target. */
export function goalProgress(savedCents: number, targetCents: number | null) {
  if (!targetCents || targetCents <= 0) return 0
  return Math.min(1, Math.max(0, savedCents / targetCents))
}

/**
 * Months left to save, counting the current one: from December 2 to June 30 there are 7
 * contributions (December to June). Null when the target date has passed.
 */
export function monthsLeft(today: string, targetDate: string) {
  if (targetDate < today) return null
  const index = (date: string) => Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7))
  return index(monthOf(targetDate)) - index(monthOf(today)) + 1
}

/**
 * What to put in each month to reach the target on time (plan §7.6): what is missing ÷ months
 * left, rounded up to the cent. 0 when nothing is missing; null when the date has passed.
 */
export function monthlyNeededCents(remainingCents: number, today: string, targetDate: string) {
  if (remainingCents <= 0) return 0
  const months = monthsLeft(today, targetDate)
  return months === null ? null : Math.ceil(remainingCents / months)
}

/**
 * Net contributions per month at the current pace: those of the last 90 days, or of the days
 * since the goal was created when it is newer (at least 30, so one early contribution does not
 * look like a monthly habit). Null without contributions in that time.
 */
export function monthlyPaceCents(recentCents: number, createdOn: string, today: string) {
  if (recentCents <= 0) return null
  const days = Math.min(PACE_WINDOW_DAYS, Math.max(30, daysBetween(createdOn, today) + 1))
  return Math.round((recentCents * DAYS_PER_MONTH) / days)
}

/** When the goal is reached at that pace: today plus the months it takes; null without a pace. */
export function estimatedGoalDate(remainingCents: number, paceCents: number | null, today: string) {
  if (remainingCents <= 0) return today
  if (!paceCents || paceCents <= 0) return null
  return addMonthsToDate(today, Math.ceil(remainingCents / paceCents))
}

/** The emergency fund's target: the average monthly spending times the months chosen. */
export function emergencyTargetCents(averageMonthlySpendingCents: number | null, months: number) {
  return averageMonthlySpendingCents && averageMonthlySpendingCents > 0
    ? averageMonthlySpendingCents * months
    : null
}

/**
 * Months of spending the saved money covers (plan §7.6): saved ÷ average monthly spending, with one
 * decimal. The prototype divided by what was left over each month instead, which is not what the
 * cushion has to cover. Null without spending to compare with.
 */
export function monthsCovered(savedCents: number, averageMonthlySpendingCents: number | null) {
  if (!averageMonthlySpendingCents || averageMonthlySpendingCents <= 0) return null
  return Math.floor((savedCents * 10) / averageMonthlySpendingCents) / 10
}

// Budgets

/** Budgets warn at 80 % and at 100 % (plan §3.10). */
export const BUDGET_WARNING_BP = 8000

export const BUDGET_STATUSES = ['ok', 'warning', 'over'] as const
export type BudgetStatus = (typeof BUDGET_STATUSES)[number]

/** Share of the budget spent in basis points (10000 = all of it). */
export function budgetUsedBp(spentCents: number, budgetCents: number) {
  return budgetCents > 0 ? Math.round((spentCents * FULL_PERCENT_BP) / budgetCents) : 0
}

/** 'over' once the spending reaches the budget, 'warning' from 80 %. */
export function budgetStatus(spentCents: number, budgetCents: number): BudgetStatus {
  const used = budgetUsedBp(spentCents, budgetCents)
  if (used >= FULL_PERCENT_BP) return 'over'
  return used >= BUDGET_WARNING_BP ? 'warning' : 'ok'
}

/**
 * The warning an expense brings, when it moves the category to a worse status: from 'ok' to
 * 'warning' or 'over', or from 'warning' to 'over'. Null when the status stays the same.
 */
export function budgetCrossing(
  spentBeforeCents: number,
  spentAfterCents: number,
  budgetCents: number,
): BudgetStatus | null {
  const order: Record<BudgetStatus, number> = { ok: 0, warning: 1, over: 2 }
  const before = budgetStatus(spentBeforeCents, budgetCents)
  const after = budgetStatus(spentAfterCents, budgetCents)
  return order[after] > order[before] ? after : null
}
