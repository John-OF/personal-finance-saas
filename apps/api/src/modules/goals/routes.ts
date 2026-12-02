import {
  goalContributionInputSchema,
  goalInputSchema,
  goalUpdateSchema,
  type Goal,
  type GoalsResponse,
  type GoalUpdate,
} from '@pf/shared'
import { Hono, type Context } from 'hono'
import type { AppEnv } from '../../env'
import { apiError } from '../../lib/errors'
import { isUuid } from '../../lib/ids'
import { validate } from '../../lib/validation'
import { requireAuth } from '../../middleware/auth'
import { withUserDb } from '../../middleware/db'
import {
  contributionErrors,
  createContribution,
  createGoal,
  deleteContribution,
  deleteGoal,
  findContribution,
  findGoal,
  goalAccountErrors,
  goalDetail,
  hasEmergencyFund,
  hasTransfers,
  listGoals,
  spendingAverage,
  updateContribution,
  updateGoal,
  userToday,
} from './repo'

// Plan §8. Another user's goal answers 404, like one that does not exist (plan §9.3). The
// transfers contributions make are changed from here, not from /transactions.

const goalNotFound = (c: Context<AppEnv>) =>
  apiError(c, 404, 'not_found', 'No encontramos esa meta.')
const contributionNotFound = (c: Context<AppEnv>) =>
  apiError(c, 404, 'not_found', 'No encontramos ese aporte.')
const invalid = (c: Context<AppEnv>, fields: Record<string, string[]>) =>
  apiError(c, 400, 'validation_error', 'Revisa los datos enviados.', fields)

const param = (c: Context<AppEnv>, name: string) => {
  const value = c.req.param(name)
  return value && isUuid(value) ? value : null
}

/** A custom goal has a target and the emergency fund has months; neither takes the other's. */
function typeErrors(goal: Goal, update: GoalUpdate) {
  if (goal.type === 'custom' && update.emergencyMonths !== undefined) {
    return { emergencyMonths: ['Solo el fondo de emergencia se mide en meses.'] }
  }
  if (goal.type === 'emergency_fund' && update.targetCents !== undefined) {
    return { targetCents: ['El objetivo del fondo de emergencia sale de tu gasto mensual.'] }
  }
  return null
}

export const goalRoutes = new Hono<AppEnv>()
  .use(requireAuth, withUserDb)
  .get('/', async (c) => {
    const today = await userToday(c.var.db, c.var.userId)
    const body: GoalsResponse = {
      goals: await listGoals(c.var.db, c.var.userId, today),
      ...(await spendingAverage(c.var.db, c.var.userId, today)),
    }
    return c.json(body)
  })
  .post('/', validate('json', goalInputSchema), async (c) => {
    const input = c.req.valid('json')
    const errors = await goalAccountErrors(c.var.db, c.var.userId, input.accountId)
    if (errors) return invalid(c, errors)
    if (input.type === 'emergency_fund' && (await hasEmergencyFund(c.var.db, c.var.userId))) {
      return apiError(c, 409, 'emergency_fund_exists', 'Ya tienes un fondo de emergencia.')
    }
    const today = await userToday(c.var.db, c.var.userId)
    return c.json(await createGoal(c.var.db, c.var.userId, input, today), 201)
  })
  .get('/:goalId', async (c) => {
    const goalId = param(c, 'goalId')
    if (!goalId) return goalNotFound(c)
    const today = await userToday(c.var.db, c.var.userId)
    const detail = await goalDetail(c.var.db, c.var.userId, goalId, today)
    return detail ? c.json(detail) : goalNotFound(c)
  })
  .patch('/:goalId', validate('json', goalUpdateSchema), async (c) => {
    const goalId = param(c, 'goalId')
    const today = await userToday(c.var.db, c.var.userId)
    const goal = goalId ? await findGoal(c.var.db, c.var.userId, goalId, today) : null
    if (!goal) return goalNotFound(c)
    const update = c.req.valid('json')
    const errors =
      typeErrors(goal, update) ??
      (await goalAccountErrors(c.var.db, c.var.userId, update.accountId))
    if (errors) return invalid(c, errors)
    if (
      update.accountId !== undefined &&
      update.accountId !== goal.accountId &&
      (await hasTransfers(c.var.db, c.var.userId, goal.id))
    ) {
      return apiError(
        c,
        409,
        'has_transfers',
        'Esta meta tiene aportes que movieron dinero a su cuenta. Para cambiarla, quita antes la cuenta de esos aportes.',
      )
    }
    const updated = await updateGoal(c.var.db, c.var.userId, goal.id, update, today)
    return updated ? c.json(updated) : goalNotFound(c)
  })
  .delete('/:goalId', async (c) => {
    const goalId = param(c, 'goalId')
    const deleted = goalId ? await deleteGoal(c.var.db, c.var.userId, goalId) : false
    return deleted ? c.body(null, 204) : goalNotFound(c)
  })
  .post('/:goalId/contributions', validate('json', goalContributionInputSchema), async (c) => {
    const goalId = param(c, 'goalId')
    const today = await userToday(c.var.db, c.var.userId)
    const goal = goalId ? await findGoal(c.var.db, c.var.userId, goalId, today) : null
    if (!goal) return goalNotFound(c)
    const input = c.req.valid('json')
    const errors = await contributionErrors(c.var.db, c.var.userId, goal, input)
    if (errors) return invalid(c, errors)
    return c.json(await createContribution(c.var.db, c.var.userId, goal, input), 201)
  })
  .put(
    '/:goalId/contributions/:contributionId',
    validate('json', goalContributionInputSchema),
    async (c) => {
      const goalId = param(c, 'goalId')
      const contributionId = param(c, 'contributionId')
      const today = await userToday(c.var.db, c.var.userId)
      const goal = goalId ? await findGoal(c.var.db, c.var.userId, goalId, today) : null
      if (!goal) return goalNotFound(c)
      const contribution = contributionId
        ? await findContribution(c.var.db, c.var.userId, goal.id, contributionId)
        : null
      if (!contribution) return contributionNotFound(c)
      const input = c.req.valid('json')
      const errors = await contributionErrors(c.var.db, c.var.userId, goal, input, contribution)
      if (errors) return invalid(c, errors)
      const updated = await updateContribution(c.var.db, c.var.userId, goal, contribution, input)
      return updated ? c.json(updated) : contributionNotFound(c)
    },
  )
  .delete('/:goalId/contributions/:contributionId', async (c) => {
    const goalId = param(c, 'goalId')
    const contributionId = param(c, 'contributionId')
    const contribution =
      goalId && contributionId
        ? await findContribution(c.var.db, c.var.userId, goalId, contributionId)
        : null
    if (!goalId || !contribution) return contributionNotFound(c)
    const today = await userToday(c.var.db, c.var.userId)
    const goal = await findGoal(c.var.db, c.var.userId, goalId, today)
    // Taking a contribution back must not leave the goal below zero.
    if (goal && goal.savedCents - contribution.amountCents < 0) {
      return apiError(
        c,
        409,
        'would_be_negative',
        'Sin este aporte, la meta quedaría en negativo: borra antes los retiros que vinieron después.',
      )
    }
    await deleteContribution(c.var.db, c.var.userId, goalId, contribution)
    return c.body(null, 204)
  })
