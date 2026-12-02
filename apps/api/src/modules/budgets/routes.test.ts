import type { Account, BudgetsResponse, CategoriesResponse, Category } from '@pf/shared'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { apiClient } from '../../test/client'
import { startApiDatabase } from '../../test/db'

vi.mock('../../lib/session', async () => (await import('../../test/app')).mockSession())

const USER_A = '00000000-0000-4000-8000-00000000000a'
const USER_B = '00000000-0000-4000-8000-00000000000b'

let database: Awaited<ReturnType<typeof startApiDatabase>>
let client: ReturnType<typeof apiClient>
let account: Account
let expenses: Category[]
let income: Category

beforeAll(async () => {
  database = await startApiDatabase()
  client = apiClient(database.connectionString)
  await database.asAdmin((db) =>
    db.exec(`insert into auth.users (id) values ('${USER_A}'), ('${USER_B}')`),
  )
  account = await client.json<Account>('POST', '/accounts', USER_A, {
    name: 'Banco',
    type: 'bank',
    initialBalanceCents: 0,
  })
  const { categories } = await client.json<CategoriesResponse>('GET', '/categories', USER_A)
  expenses = categories.filter(({ kind }) => kind === 'expense')
  const found = categories.find(({ kind }) => kind === 'income')
  if (!found) throw new Error('no income category')
  income = found
})

afterAll(async () => {
  await database.stop()
})

const budgetsOf = (month: string, userId = USER_A) =>
  client.json<BudgetsResponse>('GET', `/budgets?month=${month}`, userId)

const setBudget = (categoryId: string, month: string, amountCents: number | null) =>
  client.call('PUT', `/budgets/${categoryId}`, USER_A, { month, amountCents })

const spend = (categoryId: string, date: string, amountCents: number) =>
  client.json('POST', '/transactions', USER_A, {
    kind: 'expense',
    date,
    amountCents,
    accountId: account.id,
    categoryId,
  })

describe('budgets', () => {
  it('requires a session', async () => {
    expect((await client.call('GET', '/budgets?month=2026-11')).status).toBe(401)
  })

  it('applies a budget from its month on, with the spending of each month', async () => {
    const [food] = expenses
    if (!food) throw new Error('no expense category')
    expect((await setBudget(food.id, '2026-11', 30_000)).status).toBe(200)
    await spend(food.id, '2026-11-05', 25_000)
    await spend(food.id, '2027-01-05', 1_000)

    expect((await budgetsOf('2026-10')).budgets).toEqual([])
    expect((await budgetsOf('2026-11')).budgets).toEqual([
      { categoryId: food.id, amountCents: 30_000, startMonth: '2026-11', spentCents: 25_000 },
    ])
    expect((await budgetsOf('2027-01')).budgets).toEqual([
      { categoryId: food.id, amountCents: 30_000, startMonth: '2026-11', spentCents: 1_000 },
    ])
  })

  it('changes from a month on without touching the months before, and removes', async () => {
    const [, transport] = expenses
    if (!transport) throw new Error('no expense category')
    await setBudget(transport.id, '2026-11', 10_000)
    await setBudget(transport.id, '2027-01', 12_000)
    await setBudget(transport.id, '2027-03', null)
    const amountIn = async (month: string) =>
      (await budgetsOf(month)).budgets.find(({ categoryId }) => categoryId === transport.id)
        ?.amountCents
    expect(await amountIn('2026-12')).toBe(10_000)
    expect(await amountIn('2027-02')).toBe(12_000)
    expect(await amountIn('2027-03')).toBeUndefined()

    // Back to what the month inherits: the change disappears.
    await setBudget(transport.id, '2027-01', 10_000)
    const version = (await budgetsOf('2027-02')).budgets.find(
      ({ categoryId }) => categoryId === transport.id,
    )
    expect(version).toMatchObject({ amountCents: 10_000, startMonth: '2026-11' })
  })

  it('lists the spending of categories without a budget', async () => {
    const other = expenses[3]
    if (!other) throw new Error('no expense category')
    await spend(other.id, '2026-11-20', 7_000)
    const { unbudgeted } = await budgetsOf('2026-11')
    expect(unbudgeted).toContainEqual({ categoryId: other.id, spentCents: 7_000 })
  })

  it('only takes the users expense categories', async () => {
    expect((await setBudget(income.id, '2026-11', 100)).status).toBe(404)
    const [food] = expenses
    const res = await client.call('PUT', `/budgets/${food?.id}`, USER_B, {
      month: '2026-11',
      amountCents: 100,
    })
    expect(res.status).toBe(404)
    expect((await budgetsOf('2026-11', USER_B)).budgets).toEqual([])
  })

  it('rejects an invalid month', async () => {
    expect((await client.call('GET', '/budgets?month=2026-13', USER_A)).status).toBe(400)
  })
})
