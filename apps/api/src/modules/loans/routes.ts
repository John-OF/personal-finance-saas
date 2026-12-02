import {
  loanCollectionInputSchema,
  loanInputSchema,
  loanUpdateSchema,
  type LoansResponse,
} from '@pf/shared'
import { Hono, type Context } from 'hono'
import type { AppEnv } from '../../env'
import { apiError } from '../../lib/errors'
import { isUuid } from '../../lib/ids'
import { validate } from '../../lib/validation'
import { requireAuth } from '../../middleware/auth'
import { withUserDb } from '../../middleware/db'
import {
  collectionErrors,
  createCollection,
  createLoan,
  deleteLoan,
  findLoan,
  listLoans,
  loanDetail,
  loanReferenceErrors,
  updateCollection,
  updateLoan,
} from './repo'

// Plan §8. Another user's loan answers 404, like one that does not exist (plan §9.3).
// Collections are deleted and restored through /transactions, like any other transaction; writing
// a loan off (incobrable) is PATCH { writtenOff: true }.

const loanNotFound = (c: Context<AppEnv>) =>
  apiError(c, 404, 'not_found', 'No encontramos ese préstamo.')
const invalid = (c: Context<AppEnv>, fields: Record<string, string[]>) =>
  apiError(c, 400, 'validation_error', 'Revisa los datos enviados.', fields)

const param = (c: Context<AppEnv>, name: string) => {
  const value = c.req.param(name)
  return value && isUuid(value) ? value : null
}

export const loanRoutes = new Hono<AppEnv>()
  .use(requireAuth, withUserDb)
  .get('/', async (c) => {
    const body: LoansResponse = { loans: await listLoans(c.var.db, c.var.userId) }
    return c.json(body)
  })
  .post('/', validate('json', loanInputSchema), async (c) => {
    const input = c.req.valid('json')
    const errors = await loanReferenceErrors(c.var.db, c.var.userId, input)
    if (errors) return invalid(c, errors)
    return c.json(await createLoan(c.var.db, c.var.userId, input), 201)
  })
  .get('/:loanId', async (c) => {
    const loanId = param(c, 'loanId')
    const detail = loanId ? await loanDetail(c.var.db, c.var.userId, loanId) : null
    return detail ? c.json(detail) : loanNotFound(c)
  })
  .patch('/:loanId', validate('json', loanUpdateSchema), async (c) => {
    const loanId = param(c, 'loanId')
    if (!loanId) return loanNotFound(c)
    const update = c.req.valid('json')
    const errors = await loanReferenceErrors(c.var.db, c.var.userId, update)
    if (errors) return invalid(c, errors)
    const result = await updateLoan(c.var.db, c.var.userId, loanId, update)
    if (result === 'not_found') return loanNotFound(c)
    if (result === 'invalid_dates') {
      return invalid(c, {
        expectedReturnDate: ['La fecha de devolución no puede ser anterior al préstamo.'],
      })
    }
    return c.json(result)
  })
  .delete('/:loanId', async (c) => {
    const loanId = param(c, 'loanId')
    const deleted = loanId ? await deleteLoan(c.var.db, c.var.userId, loanId) : false
    return deleted ? c.body(null, 204) : loanNotFound(c)
  })
  .post('/:loanId/collections', validate('json', loanCollectionInputSchema), async (c) => {
    const loanId = param(c, 'loanId')
    const loan = loanId ? await findLoan(c.var.db, c.var.userId, loanId) : null
    if (!loan) return loanNotFound(c)
    const input = c.req.valid('json')
    const errors = await collectionErrors(c.var.db, c.var.userId, loan, input)
    if (errors) return invalid(c, errors)
    return c.json(await createCollection(c.var.db, c.var.userId, loan, input), 201)
  })
  .put(
    '/:loanId/collections/:transactionId',
    validate('json', loanCollectionInputSchema),
    async (c) => {
      const loanId = param(c, 'loanId')
      const transactionId = param(c, 'transactionId')
      const loan = loanId ? await findLoan(c.var.db, c.var.userId, loanId) : null
      if (!loan || !transactionId) return loanNotFound(c)
      const input = c.req.valid('json')
      const errors = await collectionErrors(c.var.db, c.var.userId, loan, input, transactionId)
      if (errors) return invalid(c, errors)
      const collection = await updateCollection(c.var.db, c.var.userId, loan, transactionId, input)
      return collection
        ? c.json(collection)
        : apiError(c, 404, 'not_found', 'No encontramos ese cobro.')
    },
  )
