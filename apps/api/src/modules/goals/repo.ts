import {
  addDays,
  addMonths,
  monthOf,
  monthRange,
  PACE_WINDOW_DAYS,
  SPENDING_AVERAGE_MONTHS,
  todayIn,
  type Goal,
  type GoalContribution,
  type GoalContributionInput,
  type GoalInput,
  type GoalUpdate,
  type SpendingAverage,
} from '@pf/shared'
import { and, asc, between, desc, eq, isNotNull, isNull, min, sql } from 'drizzle-orm'
import type { Db } from '../../db/client'
import { accounts, goalContributions, goals, transactions } from '../../db/schema'
import { findOrCreateProfile } from '../profiles/repo'

// Every query filters by the session user besides row-level security (plan §9.3). Subqueries use
// explicit names: in selected fields Drizzle leaves columns unqualified (see accounts/repo.ts).

export async function userToday(db: Db, userId: string) {
  return todayIn((await findOrCreateProfile(db, userId)).timezone)
}

/**
 * Expenses plus debt interest per month (plan §7.6), over the last complete months before
 * `today`'s, up to three. Months before the user's data started are left out, and so is the first
 * one unless it starts on its first day: a half month would make the average look smaller.
 */
export async function spendingAverage(
  db: Db,
  userId: string,
  today: string,
): Promise<SpendingAverage> {
  const [first] = await db
    .select({ date: min(transactions.date) })
    .from(transactions)
    .where(and(eq(transactions.userId, userId), isNull(transactions.deletedAt)))
  const none = { averageMonthlySpendingCents: null, spendingMonths: 0 }
  if (!first?.date) return none
  const firstFullMonth = first.date.endsWith('-01')
    ? monthOf(first.date)
    : addMonths(monthOf(first.date), 1)
  const lastMonth = addMonths(monthOf(today), -1)
  let fromMonth = addMonths(monthOf(today), -SPENDING_AVERAGE_MONTHS)
  if (firstFullMonth > fromMonth) fromMonth = firstFullMonth
  if (fromMonth > lastMonth) return none
  const months = Number(lastMonth.slice(0, 4)) * 12 + Number(lastMonth.slice(5, 7))
  const count = months - (Number(fromMonth.slice(0, 4)) * 12 + Number(fromMonth.slice(5, 7))) + 1

  const [row] = await db
    .select({
      spentCents:
        sql<number>`coalesce(sum(${transactions.amountCents}) filter (where ${transactions.kind} = 'expense'), 0)
        + coalesce(sum(${transactions.interestCents}) filter (where ${transactions.kind} = 'debt_payment'), 0)`.mapWith(
          Number,
        ),
    })
    .from(transactions)
    .where(
      and(
        eq(transactions.userId, userId),
        isNull(transactions.deletedAt),
        between(transactions.date, monthRange(fromMonth).from, monthRange(lastMonth).to),
      ),
    )
  return {
    averageMonthlySpendingCents: Math.round((row?.spentCents ?? 0) / count),
    spendingMonths: count,
  }
}

const overContributions = (expression: string) =>
  sql.raw(`(select ${expression} from goal_contributions gc
    where gc.user_id = goals.user_id and gc.goal_id = goals.id)`)

const goalColumns = (today: string) => ({
  id: goals.id,
  type: goals.type,
  name: goals.name,
  targetCents: goals.targetCents,
  emergencyMonths: goals.emergencyMonths,
  targetDate: goals.targetDate,
  accountId: goals.accountId,
  initialSavedCents: goals.initialSavedCents,
  archivedAt: goals.archivedAt,
  createdOn: sql<string>`(${goals.createdAt} at time zone 'UTC')::date::text`,
  contributedCents: sql<number>`coalesce(${overContributions('sum(gc.amount_cents)')}, 0)`.mapWith(
    Number,
  ),
  contributionCount: sql<number>`${overContributions('count(*)')}`.mapWith(Number),
  lastContributionDate: sql<string | null>`${overContributions('max(gc.date)::text')}`,
  recentContributionsCents:
    sql<number>`coalesce((select sum(gc.amount_cents) from ${goalContributions} gc
    where gc.user_id = goals.user_id and gc.goal_id = goals.id
      and gc.date > ${addDays(today, -PACE_WINDOW_DAYS)}::date), 0)`.mapWith(Number),
})

type GoalRow = Omit<Goal, 'archived' | 'savedCents'> & {
  archivedAt: Date | null
  contributedCents: number
}

function toGoal({ archivedAt, contributedCents, ...row }: GoalRow): Goal {
  return {
    ...row,
    archived: archivedAt !== null,
    savedCents: row.initialSavedCents + contributedCents,
  }
}

/** Not archived first, then in the order they were created. */
export async function listGoals(db: Db, userId: string, today: string) {
  const rows = await db
    .select(goalColumns(today))
    .from(goals)
    .where(eq(goals.userId, userId))
    .orderBy(sql`${goals.archivedAt} is not null`, asc(goals.createdAt))
  return rows.map(toGoal)
}

/** The goal with its figures, or null when it does not exist or belongs to someone else. */
export async function findGoal(db: Db, userId: string, goalId: string, today: string) {
  const [row] = await db
    .select(goalColumns(today))
    .from(goals)
    .where(and(eq(goals.userId, userId), eq(goals.id, goalId)))
  return row ? toGoal(row) : null
}

async function ownsAccount(db: Db, userId: string, accountId: string) {
  const [row] = await db
    .select({ id: accounts.id })
    .from(accounts)
    .where(and(eq(accounts.userId, userId), eq(accounts.id, accountId)))
  return row !== undefined
}

/** Field errors for an account that is not the user's; null otherwise. */
export async function goalAccountErrors(
  db: Db,
  userId: string,
  accountId: string | null | undefined,
) {
  if (accountId && !(await ownsAccount(db, userId, accountId))) {
    return { accountId: ['Elige una de tus cuentas.'] }
  }
  return null
}

/** Whether the user already has an emergency fund. */
export async function hasEmergencyFund(db: Db, userId: string) {
  const [row] = await db
    .select({ id: goals.id })
    .from(goals)
    .where(and(eq(goals.userId, userId), eq(goals.type, 'emergency_fund')))
  return row !== undefined
}

export async function createGoal(db: Db, userId: string, input: GoalInput, today: string) {
  await findOrCreateProfile(db, userId)
  const [row] = await db
    .insert(goals)
    .values({ ...input, userId })
    .returning({ id: goals.id })
  const goal = row && (await findGoal(db, userId, row.id, today))
  if (!goal) throw new Error('goal not created')
  return goal
}

/** Whether contributions of the goal moved money (into or out of its account). */
export async function hasTransfers(db: Db, userId: string, goalId: string) {
  const [row] = await db
    .select({ id: goalContributions.id })
    .from(goalContributions)
    .where(
      and(
        eq(goalContributions.userId, userId),
        eq(goalContributions.goalId, goalId),
        isNotNull(goalContributions.transactionId),
      ),
    )
    .limit(1)
  return row !== undefined
}

export async function updateGoal(
  db: Db,
  userId: string,
  goalId: string,
  { archived, ...fields }: GoalUpdate,
  today: string,
) {
  const [row] = await db
    .update(goals)
    .set({
      ...fields,
      ...(archived !== undefined && {
        archivedAt: archived ? sql`coalesce(${goals.archivedAt}, now())` : null,
      }),
      updatedAt: sql`now()`,
    })
    .where(and(eq(goals.userId, userId), eq(goals.id, goalId)))
    .returning({ id: goals.id })
  return row ? findGoal(db, userId, row.id, today) : null
}

/**
 * Deletes the goal with its contributions. The transfers they made stay, as plain transfers: the
 * money did move.
 */
export async function deleteGoal(db: Db, userId: string, goalId: string) {
  const deleted = await db
    .delete(goals)
    .where(and(eq(goals.userId, userId), eq(goals.id, goalId)))
    .returning({ id: goals.id })
  return deleted.length > 0
}

const contributionColumns = {
  id: goalContributions.id,
  date: goalContributions.date,
  amountCents: goalContributions.amountCents,
  note: goalContributions.note,
  transactionId: goalContributions.transactionId,
  // The other account of the transfer: where the money came from, or went to on a withdrawal.
  accountId: sql<string | null>`case when ${goalContributions.amountCents} > 0
    then ${transactions.accountId} else ${transactions.toAccountId} end`,
}

const contributionOf = (userId: string, goalId: string, contributionId: string) =>
  and(
    eq(goalContributions.userId, userId),
    eq(goalContributions.goalId, goalId),
    eq(goalContributions.id, contributionId),
  )

function contributionQuery(db: Db) {
  return db
    .select(contributionColumns)
    .from(goalContributions)
    .leftJoin(
      transactions,
      and(
        eq(transactions.userId, goalContributions.userId),
        eq(transactions.id, goalContributions.transactionId),
      ),
    )
}

export async function listContributions(db: Db, userId: string, goalId: string) {
  const rows: GoalContribution[] = await contributionQuery(db)
    .where(and(eq(goalContributions.userId, userId), eq(goalContributions.goalId, goalId)))
    .orderBy(desc(goalContributions.date), desc(goalContributions.createdAt))
  return rows
}

/** The goal's contribution, or null. */
export async function findContribution(
  db: Db,
  userId: string,
  goalId: string,
  contributionId: string,
) {
  const [row]: GoalContribution[] = await contributionQuery(db).where(
    contributionOf(userId, goalId, contributionId),
  )
  return row ?? null
}

export async function goalDetail(db: Db, userId: string, goalId: string, today: string) {
  const goal = await findGoal(db, userId, goalId, today)
  if (!goal) return null
  return {
    goal,
    contributions: await listContributions(db, userId, goalId),
    ...(await spendingAverage(db, userId, today)),
  }
}

/**
 * Field errors for a contribution: an account to move money with when the goal has none (or the
 * same one, or someone else's), or a withdrawal larger than what the goal holds, counting the
 * contribution being edited.
 */
export async function contributionErrors(
  db: Db,
  userId: string,
  goal: Goal,
  input: GoalContributionInput,
  edited?: GoalContribution,
) {
  if (input.accountId) {
    if (!goal.accountId) {
      return {
        accountId: [
          'Esta meta no tiene una cuenta donde guardar el dinero: elígela al editar la meta.',
        ],
      }
    }
    if (input.accountId === goal.accountId) {
      return { accountId: ['Elige otra cuenta: el dinero de la meta ya está en esa.'] }
    }
    if (!(await ownsAccount(db, userId, input.accountId))) {
      return { accountId: ['Elige una de tus cuentas.'] }
    }
  }
  const saved = goal.savedCents - (edited?.amountCents ?? 0)
  if (saved + input.amountCents < 0) {
    return { amountCents: ['No puedes sacar más de lo que tiene la meta.'] }
  }
  return null
}

/** The transfer a contribution makes: from the other account into the goal's, or back. */
function transferOf(goal: Goal, input: GoalContributionInput, accountId: string) {
  const goalAccountId = goal.accountId ?? ''
  const deposit = input.amountCents > 0
  return {
    kind: 'transfer' as const,
    date: input.date,
    amountCents: Math.abs(input.amountCents),
    accountId: deposit ? accountId : goalAccountId,
    toAccountId: deposit ? goalAccountId : accountId,
    note: input.note ?? '',
  }
}

const contributionFields = (input: GoalContributionInput) => ({
  date: input.date,
  amountCents: input.amountCents,
  note: input.note ?? '',
})

export async function createContribution(
  db: Db,
  userId: string,
  goal: Goal,
  input: GoalContributionInput,
) {
  let transactionId: string | null = null
  if (input.accountId) {
    const [transfer] = await db
      .insert(transactions)
      .values({ ...transferOf(goal, input, input.accountId), userId })
      .returning({ id: transactions.id })
    transactionId = transfer?.id ?? null
  }
  const [row] = await db
    .insert(goalContributions)
    .values({ ...contributionFields(input), userId, goalId: goal.id, transactionId })
    .returning({ id: goalContributions.id })
  const contribution = row && (await findContribution(db, userId, goal.id, row.id))
  if (!contribution) throw new Error('contribution not created')
  return contribution
}

/**
 * Changes a contribution and keeps its transfer in step: updated, made, or removed when
 * `accountId` is now empty.
 */
export async function updateContribution(
  db: Db,
  userId: string,
  goal: Goal,
  contribution: GoalContribution,
  input: GoalContributionInput,
) {
  let transactionId = contribution.transactionId
  if (input.accountId && transactionId) {
    await db
      .update(transactions)
      .set(transferOf(goal, input, input.accountId))
      .where(and(eq(transactions.userId, userId), eq(transactions.id, transactionId)))
  } else if (input.accountId) {
    const [transfer] = await db
      .insert(transactions)
      .values({ ...transferOf(goal, input, input.accountId), userId })
      .returning({ id: transactions.id })
    transactionId = transfer?.id ?? null
  } else {
    transactionId = null
  }
  await db
    .update(goalContributions)
    .set({ ...contributionFields(input), transactionId, updatedAt: sql`now()` })
    .where(contributionOf(userId, goal.id, contribution.id))
  if (contribution.transactionId && !transactionId) {
    await db
      .delete(transactions)
      .where(and(eq(transactions.userId, userId), eq(transactions.id, contribution.transactionId)))
  }
  return findContribution(db, userId, goal.id, contribution.id)
}

/** Deletes the contribution and the transfer it made, if any (its foreign key cascades). */
export async function deleteContribution(
  db: Db,
  userId: string,
  goalId: string,
  contribution: GoalContribution,
) {
  if (contribution.transactionId) {
    await db
      .delete(transactions)
      .where(and(eq(transactions.userId, userId), eq(transactions.id, contribution.transactionId)))
  } else {
    await db.delete(goalContributions).where(contributionOf(userId, goalId, contribution.id))
  }
}
