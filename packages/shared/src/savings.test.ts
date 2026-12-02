import { describe, expect, it } from 'vitest'
import { missingModuleRequirement } from './preferences'
import {
  budgetCrossing,
  budgetStatus,
  budgetUsedBp,
  emergencyTargetCents,
  estimatedGoalDate,
  goalProgress,
  goalStatus,
  monthlyNeededCents,
  monthlyPaceCents,
  monthsCovered,
  monthsLeft,
} from './savings'
import {
  budgetInputSchema,
  goalContributionInputSchema,
  goalInputSchema,
  goalUpdateSchema,
} from './savings-contracts'

describe('goals', () => {
  it('is achieved once the saved money reaches the target', () => {
    expect(goalStatus(50_00, 100_00, false)).toBe('active')
    expect(goalStatus(100_00, 100_00, false)).toBe('achieved')
    expect(goalStatus(100_00, 100_00, true)).toBe('archived')
    // An emergency fund without spending to measure has no target yet.
    expect(goalStatus(100_00, null, false)).toBe('active')
  })

  it('keeps the progress between 0 and 1', () => {
    expect(goalProgress(25_00, 100_00)).toBe(0.25)
    expect(goalProgress(150_00, 100_00)).toBe(1)
    expect(goalProgress(10_00, null)).toBe(0)
  })

  it('counts the current month among the months left', () => {
    expect(monthsLeft('2026-12-02', '2027-06-30')).toBe(7)
    expect(monthsLeft('2026-12-02', '2026-12-31')).toBe(1)
    expect(monthsLeft('2026-12-02', '2026-12-01')).toBeNull()
  })

  it('splits what is missing over the months left, rounding up', () => {
    expect(monthlyNeededCents(700_00, '2026-12-02', '2027-06-30')).toBe(100_00)
    expect(monthlyNeededCents(100_00, '2026-12-02', '2027-02-15')).toBe(33_34)
    expect(monthlyNeededCents(0, '2026-12-02', '2027-02-15')).toBe(0)
    expect(monthlyNeededCents(100_00, '2026-12-02', '2026-11-30')).toBeNull()
  })

  it('takes the pace over 90 days, or since the goal began (at least 30)', () => {
    // 300 in the last 90 days: about 101,47 a month.
    expect(monthlyPaceCents(300_00, '2026-01-01', '2026-12-02')).toBe(101_47)
    // A goal of 10 days: measured over 30, not over 10.
    expect(monthlyPaceCents(100_00, '2026-11-23', '2026-12-02')).toBe(101_47)
    expect(monthlyPaceCents(0, '2026-01-01', '2026-12-02')).toBeNull()
    expect(monthlyPaceCents(-50_00, '2026-01-01', '2026-12-02')).toBeNull()
  })

  it('estimates the date at the current pace', () => {
    expect(estimatedGoalDate(250_00, 100_00, '2026-12-02')).toBe('2027-03-02')
    expect(estimatedGoalDate(0, null, '2026-12-02')).toBe('2026-12-02')
    expect(estimatedGoalDate(250_00, null, '2026-12-02')).toBeNull()
  })
})

describe('emergency fund', () => {
  it('targets the average spending times the months chosen', () => {
    expect(emergencyTargetCents(800_00, 3)).toBe(2400_00)
    expect(emergencyTargetCents(null, 3)).toBeNull()
    expect(emergencyTargetCents(0, 6)).toBeNull()
  })

  it('measures the months covered against spending, not against what is left over', () => {
    expect(monthsCovered(2000_00, 800_00)).toBe(2.5)
    expect(monthsCovered(2390_00, 800_00)).toBe(2.9)
    expect(monthsCovered(500_00, null)).toBeNull()
  })
})

describe('budgets', () => {
  it('warns from 80 % and is over from 100 %', () => {
    expect(budgetUsedBp(85_00, 100_00)).toBe(8500)
    expect(budgetStatus(79_99, 100_00)).toBe('ok')
    expect(budgetStatus(80_00, 100_00)).toBe('warning')
    expect(budgetStatus(100_00, 100_00)).toBe('over')
  })

  it('reports only the change to a worse status', () => {
    expect(budgetCrossing(50_00, 85_00, 100_00)).toBe('warning')
    expect(budgetCrossing(50_00, 120_00, 100_00)).toBe('over')
    expect(budgetCrossing(85_00, 90_00, 100_00)).toBeNull()
    expect(budgetCrossing(85_00, 100_00, 100_00)).toBe('over')
    expect(budgetCrossing(120_00, 130_00, 100_00)).toBeNull()
  })
})

describe('contracts', () => {
  it('asks custom goals for a target and the emergency fund for months', () => {
    expect(
      goalInputSchema.safeParse({ type: 'custom', name: 'Viaje', targetCents: 500_00 }).success,
    ).toBe(true)
    expect(goalInputSchema.safeParse({ type: 'custom', name: 'Viaje' }).success).toBe(false)
    expect(
      goalInputSchema.safeParse({ type: 'emergency_fund', name: 'Colchón', emergencyMonths: 6 })
        .success,
    ).toBe(true)
    expect(
      goalInputSchema.safeParse({ type: 'emergency_fund', name: 'Colchón', emergencyMonths: 12 })
        .success,
    ).toBe(false)
    expect(
      goalInputSchema.safeParse({
        type: 'emergency_fund',
        name: 'Colchón',
        emergencyMonths: 3,
        targetCents: 100_00,
      }).success,
    ).toBe(false)
  })

  it('does not change the type of a goal', () => {
    expect(goalUpdateSchema.safeParse({ type: 'custom' }).success).toBe(false)
    expect(goalUpdateSchema.safeParse({}).success).toBe(false)
    expect(goalUpdateSchema.safeParse({ archived: true }).success).toBe(true)
  })

  it('takes contributions and withdrawals, but not zero', () => {
    const contribution = { date: '2026-12-02', amountCents: -20_00 }
    expect(goalContributionInputSchema.safeParse(contribution).success).toBe(true)
    expect(goalContributionInputSchema.safeParse({ ...contribution, amountCents: 0 }).success).toBe(
      false,
    )
  })

  it('sets a budget from a month, or removes it with null', () => {
    expect(budgetInputSchema.safeParse({ month: '2026-12', amountCents: 300_00 }).success).toBe(
      true,
    )
    expect(budgetInputSchema.safeParse({ month: '2026-12', amountCents: null }).success).toBe(true)
    expect(budgetInputSchema.safeParse({ month: '2026-13', amountCents: 1 }).success).toBe(false)
  })

  it('needs finances for savings and budgets', () => {
    expect(missingModuleRequirement(['savings'])).toEqual({
      module: 'savings',
      required: 'finances',
    })
    expect(missingModuleRequirement(['finances', 'budgets'])).toBeNull()
  })
})
