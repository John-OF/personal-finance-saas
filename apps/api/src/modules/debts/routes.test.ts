import type {
  Account,
  AccountsResponse,
  Contact,
  ContactsResponse,
  Debt,
  DebtAdjustment,
  DebtDetailResponse,
  DebtsResponse,
  Transaction,
  TransactionsResponse,
} from '@pf/shared'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { apiClient } from '../../test/client'
import { startApiDatabase } from '../../test/db'

vi.mock('../../lib/session', async () => (await import('../../test/app')).mockSession())

const USER_A = '00000000-0000-4000-8000-00000000000a'
const USER_B = '00000000-0000-4000-8000-00000000000b'
const UNKNOWN = '00000000-0000-4000-8000-0000000000ff'

let database: Awaited<ReturnType<typeof startApiDatabase>>
let client: ReturnType<typeof apiClient>

beforeAll(async () => {
  database = await startApiDatabase()
  client = apiClient(database.connectionString)
  await database.asAdmin((db) =>
    db.exec(`insert into auth.users (id) values ('${USER_A}'), ('${USER_B}')`),
  )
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

const balanceOf = async (accountId: string, userId = USER_A) =>
  (await client.json<AccountsResponse>('GET', '/accounts', userId)).accounts.find(
    ({ id }) => id === accountId,
  )?.balanceCents

const newContact = (body: Record<string, unknown> = {}, userId = USER_A) =>
  client.json<Contact>('POST', '/contacts', userId, { name: `Persona ${++names}`, ...body })

const newDebt = (body: Record<string, unknown> = {}, userId = USER_A) =>
  client.json<Debt>('POST', '/debts', userId, {
    name: 'Préstamo del auto',
    type: 'vehicle',
    openingBalanceCents: 100_000,
    openingDate: '2026-10-01',
    annualRateBp: 1200,
    installmentCents: 10_000,
    paymentFrequency: 'monthly',
    ...body,
  })

const detailOf = (debtId: string, userId = USER_A) =>
  client.json<DebtDetailResponse>('GET', `/debts/${debtId}`, userId)

const pay = (debtId: string, body: Record<string, unknown>) =>
  client.call('POST', `/debts/${debtId}/payments`, USER_A, {
    date: '2026-10-15',
    interestCents: 0,
    ...body,
  })

describe('contacts', () => {
  it('requires a session', async () => {
    expect((await client.call('GET', '/contacts')).status).toBe(401)
  })

  it('stores the phone in international format, or none', async () => {
    const ana = await newContact({ name: 'Ana', phone: '+593 99 123 4567', note: ' Prima ' })
    expect(ana).toEqual({
      id: ana.id,
      name: 'Ana',
      phone: '+593991234567',
      note: 'Prima',
      inUse: false,
    })
    const updated = await client.json<Contact>('PATCH', `/contacts/${ana.id}`, USER_A, {
      phone: '',
    })
    expect(updated.phone).toBeNull()
  })

  it('rejects a local number and a repeated name', async () => {
    const local = await client.call('POST', '/contacts', USER_A, {
      name: 'Luis',
      phone: '099 123 4567',
    })
    expect(local.status).toBe(400)
    expect(await local.json()).toHaveProperty('error.fields.phone')

    await newContact({ name: 'Rosa' })
    const repeated = await client.call('POST', '/contacts', USER_A, { name: 'rosa' })
    expect(repeated.status).toBe(409)
  })

  it('cannot delete someone with debts, but can delete the rest', async () => {
    const lender = await newContact()
    await newDebt({ contactId: lender.id })
    const { contacts } = await client.json<ContactsResponse>('GET', '/contacts', USER_A)
    expect(contacts.find(({ id }) => id === lender.id)?.inUse).toBe(true)
    expect((await client.call('DELETE', `/contacts/${lender.id}`, USER_A)).status).toBe(409)

    const unused = await newContact()
    expect((await client.call('DELETE', `/contacts/${unused.id}`, USER_A)).status).toBe(204)
  })

  it("hides another user's contacts", async () => {
    const mine = await newContact()
    expect((await client.call('PATCH', `/contacts/${mine.id}`, USER_B, { name: 'X' })).status).toBe(
      404,
    )
    expect((await client.call('DELETE', `/contacts/${mine.id}`, USER_B)).status).toBe(404)
    const { contacts } = await client.json<ContactsResponse>('GET', '/contacts', USER_B)
    expect(contacts.map(({ id }) => id)).not.toContain(mine.id)
  })
})

describe('debts', () => {
  it('requires a session', async () => {
    expect((await client.call('GET', '/debts')).status).toBe(401)
  })

  it('creates a debt with its figures', async () => {
    const debt = await newDebt({ nextPaymentDate: '2026-10-31' })
    expect(debt).toEqual({
      id: debt.id,
      name: 'Préstamo del auto',
      type: 'vehicle',
      contactId: null,
      openingBalanceCents: 100_000,
      openingDate: '2026-10-01',
      annualRateBp: 1200,
      installmentCents: 10_000,
      paymentFrequency: 'monthly',
      nextPaymentDate: '2026-10-31',
      note: '',
      archived: false,
      disbursementAccountId: null,
      balanceCents: 100_000,
      paidPrincipalCents: 0,
      paidInterestCents: 0,
      adjustmentsCents: 0,
      paymentCount: 0,
      lastPaymentDate: null,
    })
    const { debts } = await client.json<DebtsResponse>('GET', '/debts', USER_A)
    expect(debts).toContainEqual(debt)
  })

  it("rejects a contact or an account that are not the user's, saying which", async () => {
    const theirs = await newContact({}, USER_B)
    const theirAccount = await newAccount(USER_B)
    const res = await client.call('POST', '/debts', USER_A, {
      name: 'X',
      type: 'informal',
      openingBalanceCents: 100,
      openingDate: '2026-10-01',
      annualRateBp: 0,
      installmentCents: null,
      paymentFrequency: 'monthly',
      contactId: theirs.id,
      disbursementAccountId: theirAccount.id,
    })
    expect(res.status).toBe(400)
    expect(await res.json()).toMatchObject({
      error: {
        fields: {
          contactId: ['Elige una de las personas de tu lista.'],
          disbursementAccountId: ['Elige una de tus cuentas.'],
        },
      },
    })
  })

  it('records the money borrowed in an account, in step with the debt', async () => {
    const bank = await newAccount()
    const other = await newAccount()
    const debt = await newDebt({ disbursementAccountId: bank.id })
    expect(debt.disbursementAccountId).toBe(bank.id)
    expect(await balanceOf(bank.id)).toBe(200_000)

    // Changing the amount or the account moves the transaction along.
    await client.json('PATCH', `/debts/${debt.id}`, USER_A, {
      openingBalanceCents: 150_000,
      disbursementAccountId: other.id,
    })
    expect(await balanceOf(bank.id)).toBe(100_000)
    expect(await balanceOf(other.id)).toBe(250_000)

    // It is not edited or deleted from /transactions.
    const { transactions } = await client.json<TransactionsResponse>(
      'GET',
      `/transactions?accountId=${other.id}`,
      USER_A,
    )
    const [disbursement] = transactions
    expect(disbursement).toMatchObject({
      kind: 'debt_disbursement',
      amountCents: 150_000,
      debtId: debt.id,
      linkLabel: 'Préstamo del auto',
    })
    expect((await client.call('DELETE', `/transactions/${disbursement?.id}`, USER_A)).status).toBe(
      409,
    )

    // Without an account, it goes away.
    const unlinked = await client.json<Debt>('PATCH', `/debts/${debt.id}`, USER_A, {
      disbursementAccountId: null,
    })
    expect(unlinked.disbursementAccountId).toBeNull()
    expect(await balanceOf(other.id)).toBe(100_000)
  })

  it('takes the principal of each payment off the balance; the interest is an expense', async () => {
    const bank = await newAccount()
    const debt = await newDebt()
    const res = await pay(debt.id, {
      amountCents: 10_000,
      interestCents: 1_000,
      accountId: bank.id,
      note: 'Cuota 1',
    })
    expect(res.status).toBe(201)
    const payment = await res.json<Transaction>()
    expect(payment).toMatchObject({
      kind: 'debt_payment',
      amountCents: 10_000,
      interestCents: 1_000,
      debtId: debt.id,
      categoryId: null,
      linkLabel: 'Préstamo del auto',
      note: 'Cuota 1',
    })
    expect(await balanceOf(bank.id)).toBe(90_000)

    const { debt: after, payments } = await detailOf(debt.id)
    expect(after).toMatchObject({
      balanceCents: 91_000,
      paidPrincipalCents: 9_000,
      paidInterestCents: 1_000,
      paymentCount: 1,
      lastPaymentDate: '2026-10-15',
    })
    expect(payments).toEqual([payment])

    // In the list of transactions, only the interest counts as an expense.
    const list = await client.json<TransactionsResponse>(
      'GET',
      `/transactions?accountId=${bank.id}`,
      USER_A,
    )
    expect(list.totals).toEqual({ count: 1, incomeCents: 0, expenseCents: 1_000 })
  })

  it('refuses to pay more principal than is owed, counting the payment being edited', async () => {
    const bank = await newAccount()
    const debt = await newDebt({ openingBalanceCents: 10_000 })
    const tooMuch = await pay(debt.id, { amountCents: 10_001, accountId: bank.id })
    expect(tooMuch.status).toBe(400)
    expect(await tooMuch.json()).toHaveProperty('error.fields.amountCents')
    // With interest, the principal fits.
    expect(
      (await pay(debt.id, { amountCents: 10_500, interestCents: 500, accountId: bank.id })).status,
    ).toBe(201)

    const [payment] = (await detailOf(debt.id)).payments
    const edited = await client.json<Transaction>(
      'PUT',
      `/debts/${debt.id}/payments/${payment?.id}`,
      USER_A,
      { date: '2026-10-16', amountCents: 10_000, interestCents: 0, accountId: bank.id },
    )
    expect(edited).toMatchObject({ date: '2026-10-16', amountCents: 10_000, interestCents: 0 })
    expect((await detailOf(debt.id)).debt.balanceCents).toBe(0)
  })

  it('moves the next payment date forward when asked to', async () => {
    const bank = await newAccount()
    const debt = await newDebt({ nextPaymentDate: '2026-10-31' })
    await pay(debt.id, { amountCents: 10_000, accountId: bank.id, advanceNextPayment: true })
    expect((await detailOf(debt.id)).debt.nextPaymentDate).toBe('2026-11-30')
    await pay(debt.id, { amountCents: 10_000, accountId: bank.id })
    expect((await detailOf(debt.id)).debt.nextPaymentDate).toBe('2026-11-30')
  })

  it('deletes and restores a payment through /transactions, but does not edit it there', async () => {
    const bank = await newAccount()
    const debt = await newDebt()
    const payment = await (
      await pay(debt.id, { amountCents: 10_000, accountId: bank.id })
    ).json<Transaction>()

    const asExpense = await client.call('PUT', `/transactions/${payment.id}`, USER_A, {
      kind: 'transfer',
      date: '2026-10-15',
      amountCents: 1,
      accountId: bank.id,
      toAccountId: (await newAccount()).id,
    })
    expect(asExpense.status).toBe(409)

    expect((await client.call('DELETE', `/transactions/${payment.id}`, USER_A)).status).toBe(204)
    expect((await detailOf(debt.id)).debt.balanceCents).toBe(100_000)
    const restored = await client.json<Transaction>(
      'POST',
      `/transactions/${payment.id}/restore`,
      USER_A,
    )
    expect(restored).toMatchObject({ id: payment.id, linkLabel: 'Préstamo del auto' })
    expect((await detailOf(debt.id)).debt.balanceCents).toBe(90_000)
  })

  it('adjusts the balance either way', async () => {
    const debt = await newDebt()
    const charged = await client.json<DebtAdjustment>(
      'POST',
      `/debts/${debt.id}/adjustments`,
      USER_A,
      {
        date: '2026-10-20',
        amountCents: 2_500,
        reason: 'Interés de mora',
      },
    )
    await client.json('POST', `/debts/${debt.id}/adjustments`, USER_A, {
      date: '2026-10-21',
      amountCents: -500,
      reason: 'Corrección',
    })
    const detail = await detailOf(debt.id)
    expect(detail.debt).toMatchObject({ balanceCents: 102_000, adjustmentsCents: 2_000 })
    expect(detail.adjustments.map(({ reason }) => reason)).toEqual([
      'Corrección',
      'Interés de mora',
    ])

    expect(
      (await client.call('DELETE', `/debts/${debt.id}/adjustments/${charged.id}`, USER_A)).status,
    ).toBe(204)
    expect((await detailOf(debt.id)).debt.balanceCents).toBe(99_500)
  })

  it('archives a debt and lists it last', async () => {
    const debt = await newDebt({ name: 'Vieja' })
    const archived = await client.json<Debt>('PATCH', `/debts/${debt.id}`, USER_A, {
      archived: true,
    })
    expect(archived.archived).toBe(true)
    const { debts } = await client.json<DebtsResponse>('GET', '/debts', USER_A)
    expect(debts.at(-1)?.id).toBe(debt.id)
  })

  it('deletes a debt with its payments, giving the accounts their money back', async () => {
    const bank = await newAccount()
    const debt = await newDebt({ disbursementAccountId: bank.id })
    await pay(debt.id, { amountCents: 10_000, accountId: bank.id })
    expect(await balanceOf(bank.id)).toBe(190_000)
    expect((await client.call('DELETE', `/debts/${debt.id}`, USER_A)).status).toBe(204)
    expect(await balanceOf(bank.id)).toBe(100_000)
    expect((await client.call('GET', `/debts/${debt.id}`, USER_A)).status).toBe(404)
  })

  it("answers 404 for another user's debt, or one that does not exist", async () => {
    const debt = await newDebt()
    const theirBank = await newAccount(USER_B)
    expect((await client.call('GET', `/debts/${debt.id}`, USER_B)).status).toBe(404)
    expect((await client.call('PATCH', `/debts/${debt.id}`, USER_B, { name: 'X' })).status).toBe(
      404,
    )
    expect((await client.call('DELETE', `/debts/${debt.id}`, USER_B)).status).toBe(404)
    const payment = await client.call('POST', `/debts/${debt.id}/payments`, USER_B, {
      date: '2026-10-15',
      amountCents: 100,
      interestCents: 0,
      accountId: theirBank.id,
    })
    expect(payment.status).toBe(404)
    expect((await client.call('GET', `/debts/${UNKNOWN}`, USER_A)).status).toBe(404)
    expect((await client.call('GET', '/debts/not-a-uuid', USER_A)).status).toBe(404)
    const { debts } = await client.json<DebtsResponse>('GET', '/debts', USER_B)
    expect(debts.map(({ id }) => id)).not.toContain(debt.id)
  })

  it("pays from the user's own accounts only", async () => {
    const debt = await newDebt()
    const theirs = await newAccount(USER_B)
    const res = await pay(debt.id, { amountCents: 100, accountId: theirs.id })
    expect(res.status).toBe(400)
    expect(await res.json()).toMatchObject({
      error: { fields: { accountId: ['Elige una de tus cuentas.'] } },
    })
  })
})
