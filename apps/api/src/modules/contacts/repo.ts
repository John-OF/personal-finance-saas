import { normalizePhone, type Contact, type ContactInput, type ContactUpdate } from '@pf/shared'
import { and, eq, ne, notExists, sql } from 'drizzle-orm'
import type { Db } from '../../db/client'
import { contacts, debts, loans } from '../../db/schema'
import { findOrCreateProfile } from '../profiles/repo'

// Every query filters by the session user besides row-level security (plan §9.3).

/** Whether a debt or a loan points at the contact. Explicit names: see accounts/repo.ts. */
const inUse = sql<boolean>`(
  exists (select 1 from ${debts} d where d.user_id = contacts.user_id and d.contact_id = contacts.id)
  or exists (select 1 from ${loans} l where l.user_id = contacts.user_id and l.contact_id = contacts.id)
)`

const contactColumns = {
  id: contacts.id,
  name: contacts.name,
  phone: contacts.phone,
  note: contacts.note,
  inUse,
}

const byName = (a: Contact, b: Contact) => a.name.localeCompare(b.name, 'es')

/** Empty means no phone; anything else was checked by the schema. */
const phoneColumn = (phone: string) => (phone === '' ? null : normalizePhone(phone))

export async function listContacts(db: Db, userId: string) {
  const rows = await db.select(contactColumns).from(contacts).where(eq(contacts.userId, userId))
  return rows.sort(byName)
}

/** The contact, or null when it does not exist or belongs to someone else. */
export async function findContact(db: Db, userId: string, contactId: string) {
  const [row] = await db
    .select(contactColumns)
    .from(contacts)
    .where(and(eq(contacts.userId, userId), eq(contacts.id, contactId)))
  return row ?? null
}

/** Null when the user already has a contact with that name (ignoring case). */
export async function createContact(db: Db, userId: string, { phone, ...input }: ContactInput) {
  await findOrCreateProfile(db, userId)
  const [row] = await db
    .insert(contacts)
    .values({ ...input, userId, ...(phone !== undefined && { phone: phoneColumn(phone) }) })
    .onConflictDoNothing()
    .returning({ id: contacts.id })
  return row ? findContact(db, userId, row.id) : null
}

export async function updateContact(
  db: Db,
  userId: string,
  contactId: string,
  { phone, ...fields }: ContactUpdate,
) {
  const contact = await findContact(db, userId, contactId)
  if (!contact) return 'not_found'
  if (fields.name !== undefined) {
    const [taken] = await db
      .select({ id: contacts.id })
      .from(contacts)
      .where(
        and(
          eq(contacts.userId, userId),
          ne(contacts.id, contactId),
          sql`lower(${contacts.name}) = lower(${fields.name})`,
        ),
      )
    if (taken) return 'duplicate'
  }
  await db
    .update(contacts)
    .set({ ...fields, ...(phone !== undefined && { phone: phoneColumn(phone) }) })
    .where(and(eq(contacts.userId, userId), eq(contacts.id, contactId)))
  return (await findContact(db, userId, contactId)) ?? 'not_found'
}

/** Deletes a contact no debt or loan points at. */
export async function deleteContact(db: Db, userId: string, contactId: string) {
  const deleted = await db
    .delete(contacts)
    .where(
      and(
        eq(contacts.userId, userId),
        eq(contacts.id, contactId),
        notExists(
          db
            .select({ one: sql`1` })
            .from(debts)
            .where(and(eq(debts.userId, userId), eq(debts.contactId, contacts.id))),
        ),
        notExists(
          db
            .select({ one: sql`1` })
            .from(loans)
            .where(and(eq(loans.userId, userId), eq(loans.contactId, contacts.id))),
        ),
      ),
    )
    .returning({ id: contacts.id })
  if (deleted.length > 0) return 'deleted'
  return (await findContact(db, userId, contactId)) ? 'in_use' : 'not_found'
}

/** Whether the contact exists and is the user's. */
export async function ownsContact(db: Db, userId: string, contactId: string) {
  const [row] = await db
    .select({ id: contacts.id })
    .from(contacts)
    .where(and(eq(contacts.userId, userId), eq(contacts.id, contactId)))
  return row !== undefined
}
