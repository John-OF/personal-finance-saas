import type {
  Account,
  AccountsResponse,
  Contact,
  Loan,
  LoanDetailResponse,
  LoansResponse,
  Transaction,
  TransactionsResponse,
} from '@pf/shared'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { apiClient } from '../../test/client'
import { startApiDatabase } from '../../test/db'

vi.mock('../../lib/session', async () => (await import('../../test/app')).mockSession())

const USER_A = '00000000-0000-4000-8000-00000000000a'
const USER_B = '00000000-0000-4000-8000-00000000000b'

let database: Awaited<ReturnType<typeof startApiDatabase>>
let client: ReturnType<typeof apiClient>
let ana: Contact

beforeAll(async () => {
  database = await startApiDatabase()
  client = apiClient(database.connectionString)
  await database.asAdmin((db) =>
    db.exec(`insert into auth.users (id) values ('${USER_A}'), ('${USER_B}')`),
  )
  ana = await client.json<Contact>('POST', '/contacts', USER_A, {
    name: 'Ana',
    phone: '+593991234567',
  })
})

afterAll(async () => {
  await database.stop()
})

let names = 0
const newAccount = (userId = USER_A) =>
  client.json<Account>('POST', '/accounts', userId, {
    name: `Banco ${++names}`,
    type: 'bank',
    initialBalanceCents: 100_000,
  })

const balanceOf = async (accountId: string) =>
  (await client.json<AccountsResponse>('GET', '/accounts', USER_A)).accounts.find(
    ({ id }) => id === accountId,
  )?.balanceCents

const newLoan = (body: Record<string, unknown> = {}) =>
  client.json<Loan>('POST', '/loans', USER_A, {
    contactId: ana.id,
    amountCents: 20_000,
    date: '2026-10-01',
    ...body,
  })

const detailOf = (loanId: string) =>
  client.json<LoanDetailResponse>('GET', `/loans/${loanId}`, USER_A)

const collect = (loanId: string, body: Record<string, unknown>) =>
  client.call('POST', `/loans/${loanId}/collections`, USER_A, {
    date: '2026-10-20',
    interestCents: 0,
    ...body,
  })

describe('loans', () => {
  it('requires a session', async () => {
    expect((await client.call('GET', '/loans')).status).toBe(401)
  })

  it('lends money out of an account, which is not an expense', async () => {
    const bank = await newAccount()
    const loan = await newLoan({ accountId: bank.id, expectedReturnDate: '2026-11-01' })
    expect(loan).toEqual({
      id: loan.id,
      contactId: ana.id,
      amountCents: 20_000,
      date: '2026-10-01',
      expectedReturnDate: '2026-11-01',
      annualRateBp: 0,
      installmentCents: null,
      paymentFrequency: 'monthly',
      note: '',
      accountId: bank.id,
      writtenOff: false,
      balanceCents: 20_000,
      collectedPrincipalCents: 0,
      collectedInterestCents: 0,
      collectionCount: 0,
      lastCollectionDate: null,
    })
    expect(await balanceOf(bank.id)).toBe(80_000)

    const list = await client.json<TransactionsResponse>(
      'GET',
      `/transactions?accountId=${bank.id}`,
      USER_A,
    )
    expect(list.transactions[0]).toMatchObject({ kind: 'loan_disbursement', linkLabel: 'Ana' })
    expect(list.totals).toEqual({ count: 1, incomeCents: 0, expenseCents: 0 })
  })

  it('collects in parts; the interest is income', async () => {
    const bank = await newAccount()
    const loan = await newLoan({ annualRateBp: 1200 })
    const res = await collect(loan.id, {
      amountCents: 10_500,
      interestCents: 500,
      accountId: bank.id,
    })
    expect(res.status).toBe(201)
    const collection = await res.json<Transaction>()
    expect(collection).toMatchObject({ kind: 'loan_collection', loanId: loan.id, linkLabel: 'Ana' })
    expect(await balanceOf(bank.id)).toBe(110_500)

    const { loan: after, collections } = await detailOf(loan.id)
    expect(after).toMatchObject({
      balanceCents: 10_000,
      collectedPrincipalCents: 10_000,
      collectedInterestCents: 500,
      collectionCount: 1,
      lastCollectionDate: '2026-10-20',
    })
    expect(collections).toEqual([collection])

    // Paid back in full: more than that is refused.
    expect((await collect(loan.id, { amountCents: 10_001, accountId: bank.id })).status).toBe(400)
    expect((await collect(loan.id, { amountCents: 10_000, accountId: bank.id })).status).toBe(201)
    expect((await detailOf(loan.id)).loan.balanceCents).toBe(0)
  })

  it('edits a collection counting what it had paid back', async () => {
    const bank = await newAccount()
    const loan = await newLoan({ amountCents: 5_000 })
    const collection = await (
      await collect(loan.id, { amountCents: 5_000, accountId: bank.id })
    ).json<Transaction>()
    const edited = await client.json<Transaction>(
      'PUT',
      `/loans/${loan.id}/collections/${collection.id}`,
      USER_A,
      { date: '2026-10-21', amountCents: 4_000, interestCents: 0, accountId: bank.id },
    )
    expect(edited).toMatchObject({ amountCents: 4_000, date: '2026-10-21' })
    expect((await detailOf(loan.id)).loan.balanceCents).toBe(1_000)
  })

  it('writes a loan off and brings it back', async () => {
    const loan = await newLoan()
    const written = await client.json<Loan>('PATCH', `/loans/${loan.id}`, USER_A, {
      writtenOff: true,
    })
    expect(written.writtenOff).toBe(true)
    const back = await client.json<Loan>('PATCH', `/loans/${loan.id}`, USER_A, {
      writtenOff: false,
    })
    expect(back.writtenOff).toBe(false)
  })

  it('keeps the return date after the loan, also when only one date changes', async () => {
    const loan = await newLoan({ expectedReturnDate: '2026-10-10' })
    const res = await client.call('PATCH', `/loans/${loan.id}`, USER_A, { date: '2026-10-11' })
    expect(res.status).toBe(400)
    expect(await res.json()).toHaveProperty('error.fields.expectedReturnDate')
    const created = await client.call('POST', '/loans', USER_A, {
      contactId: ana.id,
      amountCents: 100,
      date: '2026-10-10',
      expectedReturnDate: '2026-10-09',
    })
    expect(created.status).toBe(400)
  })

  it('keeps the money lent in step with the loan', async () => {
    const bank = await newAccount()
    const loan = await newLoan({ accountId: bank.id })
    await client.json('PATCH', `/loans/${loan.id}`, USER_A, { amountCents: 30_000 })
    expect(await balanceOf(bank.id)).toBe(70_000)
    await client.json('PATCH', `/loans/${loan.id}`, USER_A, { accountId: null })
    expect(await balanceOf(bank.id)).toBe(100_000)
  })

  it('deletes a loan with its collections', async () => {
    const bank = await newAccount()
    const loan = await newLoan({ accountId: bank.id })
    await collect(loan.id, { amountCents: 5_000, accountId: bank.id })
    expect(await balanceOf(bank.id)).toBe(85_000)
    expect((await client.call('DELETE', `/loans/${loan.id}`, USER_A)).status).toBe(204)
    expect(await balanceOf(bank.id)).toBe(100_000)
  })

  it("needs one of the user's contacts and hides another user's loans", async () => {
    const theirs = await client.json<Contact>('POST', '/contacts', USER_B, { name: 'Beto' })
    const foreign = await client.call('POST', '/loans', USER_A, {
      contactId: theirs.id,
      amountCents: 100,
      date: '2026-10-01',
    })
    expect(foreign.status).toBe(400)
    expect(await foreign.json()).toMatchObject({
      error: { fields: { contactId: ['Elige una de las personas de tu lista.'] } },
    })

    const loan = await newLoan()
    expect((await client.call('GET', `/loans/${loan.id}`, USER_B)).status).toBe(404)
    expect(
      (await client.call('PATCH', `/loans/${loan.id}`, USER_B, { writtenOff: true })).status,
    ).toBe(404)
    expect((await client.call('DELETE', `/loans/${loan.id}`, USER_B)).status).toBe(404)
    const { loans } = await client.json<LoansResponse>('GET', '/loans', USER_B)
    expect(loans).toEqual([])
  })
})
