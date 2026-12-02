import {
  addMonths,
  monthOf,
  todayIn,
  type Account,
  type AccountsResponse,
  type CategoriesResponse,
  type Goal,
  type GoalContribution,
  type GoalDetailResponse,
  type GoalsResponse,
  type TransactionsResponse,
} from '@pf/shared'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { apiClient } from '../../test/client'
import { startApiDatabase } from '../../test/db'

vi.mock('../../lib/session', async () => (await import('../../test/app')).mockSession())

const USER_A = '00000000-0000-4000-8000-00000000000a'
const USER_B = '00000000-0000-4000-8000-00000000000b'
const USER_C = '00000000-0000-4000-8000-00000000000c'

let database: Awaited<ReturnType<typeof startApiDatabase>>
let client: ReturnType<typeof apiClient>

beforeAll(async () => {
  database = await startApiDatabase()
  client = apiClient(database.connectionString)
  await database.asAdmin((db) =>
    db.exec(`insert into auth.users (id) values ('${USER_A}'), ('${USER_B}'), ('${USER_C}')`),
  )
})

afterAll(async () => {
  await database.stop()
})

let names = 0
const newAccount = (userId = USER_A, type = 'bank') =>
  client.json<Account>('POST', '/accounts', userId, {
    name: `Cuenta ${++names}`,
    type,
    initialBalanceCents: 100_000,
  })

const balanceOf = async (accountId: string, userId = USER_A) =>
  (await client.json<AccountsResponse>('GET', '/accounts', userId)).accounts.find(
    ({ id }) => id === accountId,
  )?.balanceCents

const newGoal = (body: Record<string, unknown> = {}, userId = USER_A) =>
  client.json<Goal>('POST', '/goals', userId, {
    type: 'custom',
    name: `Meta ${++names}`,
    targetCents: 100_000,
    ...body,
  })

const detailOf = (goalId: string, userId = USER_A) =>
  client.json<GoalDetailResponse>('GET', `/goals/${goalId}`, userId)

const contribute = (goalId: string, body: Record<string, unknown>, userId = USER_A) =>
  client.call('POST', `/goals/${goalId}/contributions`, userId, { date: '2026-11-10', ...body })

const transactionsOf = async (accountId: string) =>
  (await client.json<TransactionsResponse>('GET', `/transactions?accountId=${accountId}`, USER_A))
    .transactions

describe('goals', () => {
  it('requires a session', async () => {
    expect((await client.call('GET', '/goals')).status).toBe(401)
  })

  it('creates a goal that starts with what was already saved', async () => {
    const goal = await newGoal({ initialSavedCents: 20_000, targetDate: '2027-06-30' })
    expect(goal).toMatchObject({
      type: 'custom',
      targetCents: 100_000,
      emergencyMonths: null,
      savedCents: 20_000,
      contributionCount: 0,
      archived: false,
    })
    const { goals } = await client.json<GoalsResponse>('GET', '/goals', USER_A)
    expect(goals.map(({ id }) => id)).toContain(goal.id)
  })

  it('hides other users goals', async () => {
    const goal = await newGoal()
    expect((await client.call('GET', `/goals/${goal.id}`, USER_B)).status).toBe(404)
    expect((await client.call('PATCH', `/goals/${goal.id}`, USER_B, { name: 'X' })).status).toBe(
      404,
    )
    expect((await client.call('DELETE', `/goals/${goal.id}`, USER_B)).status).toBe(404)
    expect((await contribute(goal.id, { amountCents: 100 }, USER_B)).status).toBe(404)
  })

  it('rejects an account that is not the users', async () => {
    const other = await newAccount(USER_B)
    const res = await client.call('POST', '/goals', USER_A, {
      type: 'custom',
      name: 'Ajena',
      targetCents: 100,
      accountId: other.id,
    })
    expect(res.status).toBe(400)
  })

  it('keeps each type to its own fields', async () => {
    const goal = await newGoal()
    const res = await client.call('PATCH', `/goals/${goal.id}`, USER_A, { emergencyMonths: 3 })
    expect(res.status).toBe(400)
  })

  it('adds contributions and withdrawals, but not below zero', async () => {
    const goal = await newGoal({ initialSavedCents: 1_000 })
    expect((await contribute(goal.id, { amountCents: 5_000 })).status).toBe(201)
    expect((await contribute(goal.id, { amountCents: -2_000 })).status).toBe(201)
    expect((await contribute(goal.id, { amountCents: -10_000 })).status).toBe(400)
    const detail = await detailOf(goal.id)
    expect(detail.goal.savedCents).toBe(4_000)
    expect(detail.goal.contributionCount).toBe(2)
    expect(detail.contributions.map(({ amountCents }) => amountCents).sort()).toEqual([
      -2_000, 5_000,
    ])
    expect(detail.contributions.every(({ transactionId }) => transactionId === null)).toBe(true)

    // Taking back the 5 000 would leave the goal at −1 000.
    const deposit = detail.contributions.find(({ amountCents }) => amountCents > 0)
    const res = await client.call(
      'DELETE',
      `/goals/${goal.id}/contributions/${deposit?.id}`,
      USER_A,
    )
    expect(res.status).toBe(409)
  })

  it('moves the money when the contribution comes from an account', async () => {
    const savings = await newAccount(USER_A, 'savings')
    const bank = await newAccount()
    const goal = await newGoal({ accountId: savings.id })

    const res = await contribute(goal.id, { amountCents: 30_000, accountId: bank.id, note: 'Nov' })
    expect(res.status).toBe(201)
    const contribution = await res.json<GoalContribution>()
    expect(contribution).toMatchObject({ amountCents: 30_000, accountId: bank.id })
    expect(await balanceOf(savings.id)).toBe(130_000)
    expect(await balanceOf(bank.id)).toBe(70_000)

    const [transfer] = await transactionsOf(bank.id)
    expect(transfer).toMatchObject({
      kind: 'transfer',
      amountCents: 30_000,
      accountId: bank.id,
      toAccountId: savings.id,
      goalId: goal.id,
      linkLabel: goal.name,
    })
    // The transfer is changed from the goal.
    const edit = await client.call('PUT', `/transactions/${transfer?.id}`, USER_A, {
      kind: 'transfer',
      date: '2026-11-10',
      amountCents: 1,
      accountId: bank.id,
      toAccountId: savings.id,
    })
    expect(edit.status).toBe(409)
    expect((await client.call('DELETE', `/transactions/${transfer?.id}`, USER_A)).status).toBe(409)

    // Editing the contribution edits the transfer.
    await client.json('PUT', `/goals/${goal.id}/contributions/${contribution.id}`, USER_A, {
      date: '2026-11-12',
      amountCents: 25_000,
      accountId: bank.id,
    })
    expect(await balanceOf(savings.id)).toBe(125_000)
    expect(await balanceOf(bank.id)).toBe(75_000)

    // A withdrawal moves it back.
    await contribute(goal.id, { amountCents: -5_000, accountId: bank.id })
    expect(await balanceOf(savings.id)).toBe(120_000)
    expect((await detailOf(goal.id)).goal.savedCents).toBe(20_000)

    // Without the account, the contribution stays and the transfer goes.
    await client.json('PUT', `/goals/${goal.id}/contributions/${contribution.id}`, USER_A, {
      date: '2026-11-12',
      amountCents: 25_000,
      accountId: null,
    })
    expect(await balanceOf(savings.id)).toBe(95_000)
    expect(await balanceOf(bank.id)).toBe(105_000)
    expect((await detailOf(goal.id)).goal.savedCents).toBe(20_000)
  })

  it('needs an account on the goal to move money, and a different one', async () => {
    const bank = await newAccount()
    const withoutAccount = await newGoal()
    expect(
      (await contribute(withoutAccount.id, { amountCents: 100, accountId: bank.id })).status,
    ).toBe(400)
    const withAccount = await newGoal({ accountId: bank.id })
    expect(
      (await contribute(withAccount.id, { amountCents: 100, accountId: bank.id })).status,
    ).toBe(400)
  })

  it('keeps the goals account while transfers point at it, and the transfers when deleted', async () => {
    const savings = await newAccount(USER_A, 'savings')
    const bank = await newAccount()
    const goal = await newGoal({ accountId: savings.id })
    await contribute(goal.id, { amountCents: 10_000, accountId: bank.id })

    const other = await newAccount(USER_A, 'savings')
    const change = await client.call('PATCH', `/goals/${goal.id}`, USER_A, { accountId: other.id })
    expect(change.status).toBe(409)
    // The account keeps the goal's money: it cannot be deleted.
    const empty = await newAccount(USER_A, 'savings')
    const another = await newGoal({ accountId: empty.id })
    expect((await client.call('DELETE', `/accounts/${empty.id}`, USER_A)).status).toBe(409)
    await client.call('DELETE', `/goals/${another.id}`, USER_A)
    expect((await client.call('DELETE', `/accounts/${empty.id}`, USER_A)).status).toBe(204)

    expect((await client.call('DELETE', `/goals/${goal.id}`, USER_A)).status).toBe(204)
    expect(await balanceOf(savings.id)).toBe(110_000)
    const [transfer] = await transactionsOf(bank.id)
    expect(transfer).toMatchObject({ kind: 'transfer', goalId: null, linkLabel: null })
  })

  it('deletes a contribution with its transfer', async () => {
    const savings = await newAccount(USER_A, 'savings')
    const bank = await newAccount()
    const goal = await newGoal({ accountId: savings.id })
    const contribution = await (
      await contribute(goal.id, { amountCents: 10_000, accountId: bank.id })
    ).json<GoalContribution>()
    const res = await client.call(
      'DELETE',
      `/goals/${goal.id}/contributions/${contribution.id}`,
      USER_A,
    )
    expect(res.status).toBe(204)
    expect(await balanceOf(bank.id)).toBe(100_000)
    expect(await transactionsOf(bank.id)).toEqual([])
    expect((await detailOf(goal.id)).contributions).toEqual([])
  })
})

describe('emergency fund', () => {
  it('allows one per user', async () => {
    const fund = { type: 'emergency_fund', name: 'Fondo de emergencia', emergencyMonths: 3 }
    const created = await client.json<Goal>('POST', '/goals', USER_B, fund)
    expect(created).toMatchObject({ targetCents: null, emergencyMonths: 3 })
    expect((await client.call('POST', '/goals', USER_B, fund)).status).toBe(409)
    const res = await client.call('PATCH', `/goals/${created.id}`, USER_B, { targetCents: 100 })
    expect(res.status).toBe(400)
  })

  it('measures spending over the last complete months since the data started', async () => {
    const today = todayIn('America/Guayaquil')
    const account = await newAccount(USER_C)
    const { categories } = await client.json<CategoriesResponse>('GET', '/categories', USER_C)
    const food = categories.find(({ kind }) => kind === 'expense')
    const spend = (month: string, amountCents: number, day = '01') =>
      client.json('POST', '/transactions', USER_C, {
        kind: 'expense',
        date: `${month}-${day}`,
        amountCents,
        accountId: account.id,
        categoryId: food?.id,
      })

    // Only a half month so far: no complete month to average.
    await spend(addMonths(monthOf(today), -1), 50_000, '15')
    let goals = await client.json<GoalsResponse>('GET', '/goals', USER_C)
    expect(goals).toMatchObject({ averageMonthlySpendingCents: null, spendingMonths: 0 })

    // From the first day of three months ago: those three months, not the current one.
    await spend(addMonths(monthOf(today), -3), 30_000)
    await spend(addMonths(monthOf(today), -2), 40_000)
    await spend(monthOf(today), 99_000)
    goals = await client.json<GoalsResponse>('GET', '/goals', USER_C)
    expect(goals).toMatchObject({ averageMonthlySpendingCents: 40_000, spendingMonths: 3 })
  })
})
