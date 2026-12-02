import {
  debtAdjustmentInputSchema,
  debtInputSchema,
  debtPaymentInputSchema,
  debtUpdateSchema,
  type DebtsResponse,
} from '@pf/shared'
import { Hono, type Context } from 'hono'
import type { AppEnv } from '../../env'
import { apiError } from '../../lib/errors'
import { isUuid } from '../../lib/ids'
import { validate } from '../../lib/validation'
import { requireAuth } from '../../middleware/auth'
import { withUserDb } from '../../middleware/db'
import {
  createAdjustment,
  createDebt,
  createPayment,
  debtDetail,
  debtReferenceErrors,
  deleteAdjustment,
  deleteDebt,
  findDebt,
  listDebts,
  paymentErrors,
  updateDebt,
  updatePayment,
} from './repo'

// Plan §8. Another user's debt answers 404, like one that does not exist (plan §9.3). Payments
// are deleted and restored through /transactions, like any other transaction.

const debtNotFound = (c: Context<AppEnv>) =>
  apiError(c, 404, 'not_found', 'No encontramos esa deuda.')
const invalid = (c: Context<AppEnv>, fields: Record<string, string[]>) =>
  apiError(c, 400, 'validation_error', 'Revisa los datos enviados.', fields)

const param = (c: Context<AppEnv>, name: string) => {
  const value = c.req.param(name)
  return value && isUuid(value) ? value : null
}

export const debtRoutes = new Hono<AppEnv>()
  .use(requireAuth, withUserDb)
  .get('/', async (c) => {
    const body: DebtsResponse = { debts: await listDebts(c.var.db, c.var.userId) }
    return c.json(body)
  })
  .post('/', validate('json', debtInputSchema), async (c) => {
    const input = c.req.valid('json')
    const errors = await debtReferenceErrors(c.var.db, c.var.userId, input)
    if (errors) return invalid(c, errors)
    return c.json(await createDebt(c.var.db, c.var.userId, input), 201)
  })
  .get('/:debtId', async (c) => {
    const debtId = param(c, 'debtId')
    const detail = debtId ? await debtDetail(c.var.db, c.var.userId, debtId) : null
    return detail ? c.json(detail) : debtNotFound(c)
  })
  .patch('/:debtId', validate('json', debtUpdateSchema), async (c) => {
    const debtId = param(c, 'debtId')
    if (!debtId) return debtNotFound(c)
    const update = c.req.valid('json')
    const errors = await debtReferenceErrors(c.var.db, c.var.userId, update)
    if (errors) return invalid(c, errors)
    const debt = await updateDebt(c.var.db, c.var.userId, debtId, update)
    return debt ? c.json(debt) : debtNotFound(c)
  })
  .delete('/:debtId', async (c) => {
    const debtId = param(c, 'debtId')
    const deleted = debtId ? await deleteDebt(c.var.db, c.var.userId, debtId) : false
    return deleted ? c.body(null, 204) : debtNotFound(c)
  })
  .post('/:debtId/payments', validate('json', debtPaymentInputSchema), async (c) => {
    const debtId = param(c, 'debtId')
    const debt = debtId ? await findDebt(c.var.db, c.var.userId, debtId) : null
    if (!debt) return debtNotFound(c)
    const input = c.req.valid('json')
    const errors = await paymentErrors(c.var.db, c.var.userId, debt, input)
    if (errors) return invalid(c, errors)
    return c.json(await createPayment(c.var.db, c.var.userId, debt, input), 201)
  })
  .put('/:debtId/payments/:transactionId', validate('json', debtPaymentInputSchema), async (c) => {
    const debtId = param(c, 'debtId')
    const transactionId = param(c, 'transactionId')
    const debt = debtId ? await findDebt(c.var.db, c.var.userId, debtId) : null
    if (!debt || !transactionId) return debtNotFound(c)
    const input = c.req.valid('json')
    const errors = await paymentErrors(c.var.db, c.var.userId, debt, input, transactionId)
    if (errors) return invalid(c, errors)
    const payment = await updatePayment(c.var.db, c.var.userId, debt, transactionId, input)
    return payment ? c.json(payment) : apiError(c, 404, 'not_found', 'No encontramos ese pago.')
  })
  .post('/:debtId/adjustments', validate('json', debtAdjustmentInputSchema), async (c) => {
    const debtId = param(c, 'debtId')
    const debt = debtId ? await findDebt(c.var.db, c.var.userId, debtId) : null
    if (!debt) return debtNotFound(c)
    return c.json(await createAdjustment(c.var.db, c.var.userId, debt.id, c.req.valid('json')), 201)
  })
  .delete('/:debtId/adjustments/:adjustmentId', async (c) => {
    const debtId = param(c, 'debtId')
    const adjustmentId = param(c, 'adjustmentId')
    const deleted =
      debtId && adjustmentId
        ? await deleteAdjustment(c.var.db, c.var.userId, debtId, adjustmentId)
        : false
    return deleted ? c.body(null, 204) : apiError(c, 404, 'not_found', 'No encontramos ese ajuste.')
  })
