import { budgetInputSchema, budgetsQuerySchema } from '@pf/shared'
import { Hono } from 'hono'
import type { AppEnv } from '../../env'
import { apiError } from '../../lib/errors'
import { isUuid } from '../../lib/ids'
import { validate } from '../../lib/validation'
import { requireAuth } from '../../middleware/auth'
import { withUserDb } from '../../middleware/db'
import { listBudgets, ownsExpenseCategory, setBudget } from './repo'

// Plan §8. A category that is not one of the user's expense categories answers 404 (plan §9.3).

export const budgetRoutes = new Hono<AppEnv>()
  .use(requireAuth, withUserDb)
  .get('/', validate('query', budgetsQuerySchema), async (c) => {
    const { month } = c.req.valid('query')
    return c.json(await listBudgets(c.var.db, c.var.userId, month))
  })
  .put('/:categoryId', validate('json', budgetInputSchema), async (c) => {
    const categoryId = c.req.param('categoryId')
    if (!isUuid(categoryId) || !(await ownsExpenseCategory(c.var.db, c.var.userId, categoryId))) {
      return apiError(c, 404, 'not_found', 'No encontramos esa categoría de gasto.')
    }
    return c.json(await setBudget(c.var.db, c.var.userId, categoryId, c.req.valid('json')))
  })
