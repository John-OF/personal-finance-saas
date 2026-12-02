import { z } from 'zod'
import { dateKeySchema, monthKeySchema } from './dates'
import { TRANSACTION_NOTE_MAX_LENGTH } from './finance'
import { MAX_AMOUNT_CENTS } from './money'
import {
  EMERGENCY_MONTHS_MAX,
  EMERGENCY_MONTHS_MIN,
  GOAL_NAME_MAX_LENGTH,
  type GoalType,
} from './savings'

/** Request and response shapes of /api/v1/goals and /api/v1/budgets (plan §8). */

const nameSchema = z
  .string()
  .trim()
  .min(1, { error: 'Ponle un nombre.' })
  .max(GOAL_NAME_MAX_LENGTH, { error: `Usa como mucho ${GOAL_NAME_MAX_LENGTH} caracteres.` })

const amountSchema = z
  .int({ error: 'Escribe un monto.' })
  .min(1, { error: 'Escribe un monto mayor a cero.' })
  .max(MAX_AMOUNT_CENTS, { error: 'Ese monto es demasiado grande.' })

const nonEmpty = (update: object) => Object.keys(update).length > 0
const NOTHING_TO_SAVE = { error: 'No hay nada que guardar.' }

// Goals

const goalFields = {
  name: nameSchema,
  /** Custom goals only: how much to save. */
  targetCents: amountSchema,
  /** Emergency fund only: months of spending to cover. */
  emergencyMonths: z
    .int({ error: 'Elige cuántos meses.' })
    .min(EMERGENCY_MONTHS_MIN, {
      error: `Elige entre ${EMERGENCY_MONTHS_MIN} y ${EMERGENCY_MONTHS_MAX} meses.`,
    })
    .max(EMERGENCY_MONTHS_MAX, {
      error: `Elige entre ${EMERGENCY_MONTHS_MIN} y ${EMERGENCY_MONTHS_MAX} meses.`,
    }),
  targetDate: dateKeySchema.nullable(),
  /** Where the money is kept; contributions can move money into it. */
  accountId: z.uuid({ error: 'Elige una de tus cuentas.' }).nullable(),
  /** What was already saved when the goal was created. */
  initialSavedCents: z
    .int({ error: 'Escribe un monto, o 0.' })
    .min(0, { error: 'No puede ser negativo.' })
    .max(MAX_AMOUNT_CENTS, { error: 'Ese monto es demasiado grande.' }),
}

export const goalInputSchema = z.discriminatedUnion('type', [
  z.strictObject({
    type: z.literal('custom'),
    name: goalFields.name,
    targetCents: goalFields.targetCents,
    targetDate: goalFields.targetDate.optional(),
    accountId: goalFields.accountId.optional(),
    initialSavedCents: goalFields.initialSavedCents.optional(),
  }),
  z.strictObject({
    type: z.literal('emergency_fund'),
    name: goalFields.name,
    emergencyMonths: goalFields.emergencyMonths,
    targetDate: goalFields.targetDate.optional(),
    accountId: goalFields.accountId.optional(),
    initialSavedCents: goalFields.initialSavedCents.optional(),
  }),
])
export type GoalInput = z.infer<typeof goalInputSchema>

/** The type does not change; `targetCents` is for custom goals, `emergencyMonths` for the fund. */
export const goalUpdateSchema = z
  .strictObject({ ...goalFields, archived: z.boolean() })
  .partial()
  .refine(nonEmpty, NOTHING_TO_SAVE)
export type GoalUpdate = z.infer<typeof goalUpdateSchema>

export interface Goal {
  id: string
  type: GoalType
  name: string
  /** Null for the emergency fund, whose target is the average spending × `emergencyMonths`. */
  targetCents: number | null
  /** Null for custom goals. */
  emergencyMonths: number | null
  targetDate: string | null
  accountId: string | null
  initialSavedCents: number
  archived: boolean
  /** The day it was created, for the pace of new goals. */
  createdOn: string
  /** What was saved at the start plus every contribution (withdrawals subtract). */
  savedCents: number
  contributionCount: number
  lastContributionDate: string | null
  /** Net contributions of the last 90 days, for the current pace. */
  recentContributionsCents: number
}

/** The spending the emergency fund is measured against (plan §7.6). */
export interface SpendingAverage {
  /**
   * Expenses plus debt interest per month, over the last complete months (up to 3) since the
   * first transaction. Null without a complete month of transactions.
   */
  averageMonthlySpendingCents: number | null
  /** How many months that average took. */
  spendingMonths: number
}

export interface GoalsResponse extends SpendingAverage {
  /** Not archived first, then by when they were created. */
  goals: Goal[]
}

export interface GoalContribution {
  id: string
  date: string
  /** Negative for a withdrawal. */
  amountCents: number
  note: string
  /** The other account of the transfer that moved the money, or null when none did. */
  accountId: string | null
  transactionId: string | null
}

export interface GoalDetailResponse extends SpendingAverage {
  goal: Goal
  /** Newest first. */
  contributions: GoalContribution[]
}

/**
 * Money put into a goal (positive) or taken out of it (negative), new or edited. With
 * `accountId`, it also moves: a transfer from that account into the goal's account, or back.
 */
export const goalContributionInputSchema = z.strictObject({
  date: dateKeySchema,
  amountCents: z
    .int({ error: 'Escribe un monto.' })
    .min(-MAX_AMOUNT_CENTS, { error: 'Ese monto es demasiado grande.' })
    .max(MAX_AMOUNT_CENTS, { error: 'Ese monto es demasiado grande.' })
    .refine((cents) => cents !== 0, { error: 'Escribe un monto distinto de cero.' }),
  note: z
    .string()
    .trim()
    .max(TRANSACTION_NOTE_MAX_LENGTH, {
      error: `Usa como mucho ${TRANSACTION_NOTE_MAX_LENGTH} caracteres.`,
    })
    .optional(),
  accountId: z.uuid({ error: 'Elige una de tus cuentas.' }).nullable().optional(),
})
export type GoalContributionInput = z.infer<typeof goalContributionInputSchema>

// Budgets

export const budgetsQuerySchema = z.strictObject({ month: monthKeySchema })

/**
 * The budget of an expense category from `month` on, until a later month changes it. Null removes
 * it from that month on.
 */
export const budgetInputSchema = z.strictObject({
  month: monthKeySchema,
  amountCents: amountSchema.nullable(),
})
export type BudgetInput = z.infer<typeof budgetInputSchema>

export interface Budget {
  categoryId: string
  amountCents: number
  /** The month this amount was set in; it applies until a later change. */
  startMonth: string
  /** Expenses of the category in the month. */
  spentCents: number
}

export interface BudgetsResponse {
  month: string
  /** Categories with a budget in the month, by name. */
  budgets: Budget[]
  /** Spending in the month of expense categories without a budget, largest first. */
  unbudgeted: { categoryId: string; spentCents: number }[]
}
