import {
  EMERGENCY_MONTHS_MIN,
  emergencyTargetCents,
  estimatedGoalDate,
  goalStatus,
  monthlyNeededCents,
  monthlyPaceCents,
  monthsCovered,
  type Goal,
  type GoalInput,
  type GoalType,
  type GoalUpdate,
} from '@pf/shared'
import type { GoalValues } from './GoalForm'

/**
 * Everything a goal's card and page show, from the goal and the average spending (which the
 * emergency fund's target follows).
 */
export function goalFigures(goal: Goal, averageSpendingCents: number | null, today: string) {
  const targetCents =
    goal.type === 'emergency_fund'
      ? emergencyTargetCents(averageSpendingCents, goal.emergencyMonths ?? 0)
      : goal.targetCents
  const remainingCents = targetCents === null ? null : Math.max(0, targetCents - goal.savedCents)
  const paceCents = monthlyPaceCents(goal.recentContributionsCents, goal.createdOn, today)
  return {
    targetCents,
    remainingCents,
    status: goalStatus(goal.savedCents, targetCents, goal.archived),
    /** To reach the target date; null without one (or once it passed). */
    monthlyNeededCents:
      remainingCents !== null && goal.targetDate
        ? monthlyNeededCents(remainingCents, today, goal.targetDate)
        : null,
    paceCents,
    estimatedDate:
      remainingCents !== null ? estimatedGoalDate(remainingCents, paceCents, today) : null,
    /** Emergency fund only. */
    monthsCovered:
      goal.type === 'emergency_fund' ? monthsCovered(goal.savedCents, averageSpendingCents) : null,
  }
}

/** The form's values as a new goal of that type. */
export function newGoalInput(type: GoalType, values: GoalValues): GoalInput {
  const common = {
    name: values.name,
    targetDate: values.targetDate,
    accountId: values.accountId,
    initialSavedCents: values.initialSavedCents,
  }
  return type === 'emergency_fund'
    ? { type, ...common, emergencyMonths: values.emergencyMonths ?? EMERGENCY_MONTHS_MIN }
    : { type, ...common, targetCents: values.targetCents ?? 0 }
}

/** The form's values as a change to the goal: every field it shows, for its type. */
export function goalUpdate(type: GoalType, values: GoalValues): GoalUpdate {
  const common = {
    name: values.name,
    targetDate: values.targetDate,
    accountId: values.accountId,
    initialSavedCents: values.initialSavedCents,
  }
  return type === 'emergency_fund'
    ? { ...common, emergencyMonths: values.emergencyMonths ?? EMERGENCY_MONTHS_MIN }
    : { ...common, targetCents: values.targetCents ?? 0 }
}

/** "1 mes", "2,5 meses". */
export function monthsText(months: number, locale: string) {
  const number = months.toLocaleString(locale, { maximumFractionDigits: 1 })
  return `${number} ${months === 1 ? 'mes' : 'meses'}`
}
