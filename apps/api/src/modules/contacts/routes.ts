import { contactInputSchema, contactUpdateSchema, type ContactsResponse } from '@pf/shared'
import { Hono, type Context } from 'hono'
import type { AppEnv } from '../../env'
import { apiError } from '../../lib/errors'
import { isUuid } from '../../lib/ids'
import { validate } from '../../lib/validation'
import { requireAuth } from '../../middleware/auth'
import { withUserDb } from '../../middleware/db'
import { createContact, deleteContact, listContacts, updateContact } from './repo'

// Plan §8. Another user's contact answers 404, like one that does not exist (plan §9.3).

const contactNotFound = (c: Context<AppEnv>) =>
  apiError(c, 404, 'not_found', 'No encontramos esa persona.')
const duplicateName = (c: Context<AppEnv>) =>
  apiError(c, 409, 'duplicate_name', 'Ya tienes a alguien con ese nombre.', {
    name: ['Ya tienes a alguien con ese nombre.'],
  })

function contactParam(c: Context<AppEnv>) {
  const contactId = c.req.param('contactId')
  return contactId && isUuid(contactId) ? contactId : null
}

export const contactRoutes = new Hono<AppEnv>()
  .use(requireAuth, withUserDb)
  .get('/', async (c) => {
    const body: ContactsResponse = { contacts: await listContacts(c.var.db, c.var.userId) }
    return c.json(body)
  })
  .post('/', validate('json', contactInputSchema), async (c) => {
    const contact = await createContact(c.var.db, c.var.userId, c.req.valid('json'))
    return contact ? c.json(contact, 201) : duplicateName(c)
  })
  .patch('/:contactId', validate('json', contactUpdateSchema), async (c) => {
    const contactId = contactParam(c)
    const result = contactId
      ? await updateContact(c.var.db, c.var.userId, contactId, c.req.valid('json'))
      : 'not_found'
    if (result === 'not_found') return contactNotFound(c)
    if (result === 'duplicate') return duplicateName(c)
    return c.json(result)
  })
  .delete('/:contactId', async (c) => {
    const contactId = contactParam(c)
    const result = contactId ? await deleteContact(c.var.db, c.var.userId, contactId) : 'not_found'
    if (result === 'in_use') {
      return apiError(
        c,
        409,
        'in_use',
        'Esta persona tiene deudas o préstamos anotados. Bórralos primero.',
      )
    }
    return result === 'deleted' ? c.body(null, 204) : contactNotFound(c)
  })
