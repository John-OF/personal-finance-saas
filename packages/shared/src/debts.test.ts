import { describe, expect, it } from 'vitest'
import { addMonthsToDate } from './dates'
import {
  addPaymentPeriods,
  coversInterest,
  debtStatus,
  isLoanOverdue,
  loanStatus,
  monthlyEquivalentCents,
  normalizePhone,
  orderDebts,
  payoff,
  payoffDate,
  periodInterestCents,
  simulateStrategy,
  whatsappUrl,
  type DebtTerms,
} from './debts'
import {
  contactInputSchema,
  debtAdjustmentInputSchema,
  debtInputSchema,
  debtPaymentInputSchema,
  loanInputSchema,
  loanUpdateSchema,
} from './debts-contracts'
import { netWorthCents } from './finance'
import { missingModuleRequirement } from './preferences'
import { formErrors } from './validation'

const ACCOUNT = '00000000-0000-4000-8000-0000000000a1'
const CONTACT = '00000000-0000-4000-8000-0000000000c1'

describe('addMonthsToDate', () => {
  it('keeps the day, or the last day of a shorter month', () => {
    expect(addMonthsToDate('2026-10-15', 1)).toBe('2026-11-15')
    expect(addMonthsToDate('2026-01-31', 1)).toBe('2026-02-28')
    expect(addMonthsToDate('2024-01-31', 1)).toBe('2024-02-29')
    expect(addMonthsToDate('2026-12-31', 2)).toBe('2027-02-28')
    expect(addMonthsToDate('2026-03-31', -1)).toBe('2026-02-28')
  })
})

describe('addPaymentPeriods', () => {
  it('moves by each frequency', () => {
    expect(addPaymentPeriods('2026-10-08', 'weekly', 2)).toBe('2026-10-22')
    expect(addPaymentPeriods('2026-10-08', 'biweekly', 1)).toBe('2026-10-22')
    expect(addPaymentPeriods('2026-10-31', 'monthly', 1)).toBe('2026-11-30')
    expect(addPaymentPeriods('2026-10-15', 'semimonthly', 1)).toBe('2026-10-30')
    expect(addPaymentPeriods('2026-10-15', 'semimonthly', 2)).toBe('2026-11-15')
    expect(addPaymentPeriods('2026-10-15', 'semimonthly', 3)).toBe('2026-11-30')
  })
})

describe('periodInterestCents', () => {
  it('is the annual rate over the periods of a year, rounded half up', () => {
    // 12 % a year on $1.000 is $10 a month.
    expect(periodInterestCents(100_000, 1200, 'monthly')).toBe(1000)
    // 18,5 % on $250 a month: 385,416… cents.
    expect(periodInterestCents(25_000, 1850, 'monthly')).toBe(385)
    expect(periodInterestCents(100_000, 1200, 'weekly')).toBe(231)
  })

  it('is zero without rate or balance', () => {
    expect(periodInterestCents(100_000, 0, 'monthly')).toBe(0)
    expect(periodInterestCents(0, 1200, 'monthly')).toBe(0)
  })
})

describe('monthlyEquivalentCents', () => {
  it('spreads a year of installments over 12 months', () => {
    expect(monthlyEquivalentCents(10_000, 'monthly')).toBe(10_000)
    expect(monthlyEquivalentCents(10_000, 'weekly')).toBe(43_333)
    expect(monthlyEquivalentCents(10_000, 'biweekly')).toBe(21_667)
    expect(monthlyEquivalentCents(10_000, 'semimonthly')).toBe(20_000)
  })
})

/** The prototype's closed formula (plan §7.5), to check the simulation against. */
function formulaPayments({ balanceCents, annualRateBp, installmentCents }: DebtTerms) {
  const r = annualRateBp / 10_000 / 12
  const p = installmentCents ?? 0
  if (r === 0) return Math.ceil(balanceCents / p)
  return Math.ceil(Math.log(p / (p - r * balanceCents)) / Math.log(1 + r))
}

describe('payoff', () => {
  it.each([
    { balanceCents: 100_000, annualRateBp: 1200, installmentCents: 10_000 },
    { balanceCents: 1_250_000, annualRateBp: 1850, installmentCents: 45_000 },
    { balanceCents: 300_000, annualRateBp: 2400, installmentCents: 9_000 },
    { balanceCents: 50_000, annualRateBp: 0, installmentCents: 7_000 },
  ])('agrees with the amortization formula for %o', (terms) => {
    const debt: DebtTerms = { ...terms, frequency: 'monthly' }
    expect(payoff(debt)?.payments).toBe(formulaPayments(debt))
  })

  it('adds up the interest and the smaller last payment', () => {
    // $1.000 at 12 %, $100 a month: 11 payments, the last one smaller.
    const result = payoff({
      balanceCents: 100_000,
      annualRateBp: 1200,
      installmentCents: 10_000,
      frequency: 'monthly',
    })
    expect(result).not.toBeNull()
    if (!result) return
    const { payments, totalInterestCents, lastPaymentCents } = result
    expect(payments).toBe(11)
    expect(lastPaymentCents).toBeLessThan(10_000)
    // Everything paid is the balance plus the interest.
    expect((payments - 1) * 10_000 + lastPaymentCents).toBe(100_000 + totalInterestCents)
  })

  it('without interest takes exactly balance over installment', () => {
    expect(
      payoff({
        balanceCents: 30_000,
        annualRateBp: 0,
        installmentCents: 10_000,
        frequency: 'weekly',
      }),
    ).toEqual({ payments: 3, totalInterestCents: 0, lastPaymentCents: 10_000 })
  })

  it('never ends when the installment does not cover the interest', () => {
    const terms: DebtTerms = {
      balanceCents: 100_000,
      annualRateBp: 1200,
      installmentCents: 1000,
      frequency: 'monthly',
    }
    expect(coversInterest(terms)).toBe(false)
    expect(payoff(terms)).toBeNull()
    expect(coversInterest({ ...terms, installmentCents: 1001 })).toBe(true)
  })

  it('never ends without an installment, and is done when nothing is owed', () => {
    const terms: DebtTerms = {
      balanceCents: 100_000,
      annualRateBp: 0,
      installmentCents: null,
      frequency: 'monthly',
    }
    expect(coversInterest(terms)).toBe(true)
    expect(payoff(terms)).toBeNull()
    expect(payoff({ ...terms, balanceCents: 0 })).toEqual({
      payments: 0,
      totalInterestCents: 0,
      lastPaymentCents: 0,
    })
  })

  it('dates the last installment from the next one', () => {
    expect(payoffDate('2026-10-31', 'monthly', 4)).toBe('2027-01-31')
    expect(payoffDate('2026-10-31', 'monthly', 1)).toBe('2026-10-31')
    expect(payoffDate('2026-10-31', 'monthly', 0)).toBeNull()
  })
})

describe('strategies', () => {
  const debts = [
    { id: 'card-like', balanceCents: 50_000, annualRateBp: 2400, monthlyPaymentCents: 5_000 },
    { id: 'small', balanceCents: 20_000, annualRateBp: 600, monthlyPaymentCents: 2_000 },
    { id: 'big', balanceCents: 400_000, annualRateBp: 1200, monthlyPaymentCents: 10_000 },
  ]

  it('orders by rate (avalanche) or by balance (snowball)', () => {
    expect(orderDebts(debts, 'avalanche').map(({ id }) => id)).toEqual([
      'card-like',
      'big',
      'small',
    ])
    expect(orderDebts(debts, 'snowball').map(({ id }) => id)).toEqual(['small', 'card-like', 'big'])
  })

  it('rolls a paid-off payment into the next debt', () => {
    const result = simulateStrategy(
      [
        { id: 'a', balanceCents: 10_000, annualRateBp: 0, monthlyPaymentCents: 1_000 },
        { id: 'b', balanceCents: 5_000, annualRateBp: 0, monthlyPaymentCents: 1_000 },
      ],
      'snowball',
      0,
    )
    // b is gone in month 5; then a gets 2.000 a month: 5.000 left → months 6, 7, 8.
    expect(result).toEqual({ months: 8, totalInterestCents: 0, paidOffInMonth: { b: 5, a: 8 } })
  })

  it('finishes sooner with an extra payment, and avalanche pays the least interest', () => {
    const base = simulateStrategy(debts, 'avalanche', 0)
    const avalanche = simulateStrategy(debts, 'avalanche', 10_000)
    const snowball = simulateStrategy(debts, 'snowball', 10_000)
    expect(base && avalanche && snowball).toBeTruthy()
    if (!base || !avalanche || !snowball) return
    expect(avalanche.months).toBeLessThan(base.months)
    expect(avalanche.totalInterestCents).toBeLessThan(base.totalInterestCents)
    expect(avalanche.totalInterestCents).toBeLessThanOrEqual(snowball.totalInterestCents)
    // Snowball clears the smallest first.
    expect(snowball.paidOffInMonth.small).toBeLessThan(avalanche.paidOffInMonth.small ?? 0)
  })

  it('gives up when the payments never catch up with the interest', () => {
    expect(
      simulateStrategy(
        [{ id: 'x', balanceCents: 100_000, annualRateBp: 6000, monthlyPaymentCents: 100 }],
        'avalanche',
        0,
      ),
    ).toBeNull()
  })

  it('has nothing to do without debts', () => {
    expect(simulateStrategy([], 'snowball', 5_000)).toEqual({
      months: 0,
      totalInterestCents: 0,
      paidOffInMonth: {},
    })
  })
})

describe('statuses', () => {
  it('derives the state of a debt and of a loan', () => {
    expect(debtStatus(100, false)).toBe('active')
    expect(debtStatus(0, false)).toBe('paid')
    expect(debtStatus(100, true)).toBe('archived')
    expect(loanStatus(100, false)).toBe('active')
    expect(loanStatus(0, false)).toBe('collected')
    expect(loanStatus(100, true)).toBe('written_off')
  })

  it('knows when a loan is late', () => {
    const loan = { balanceCents: 5_000, writtenOff: false, expectedReturnDate: '2026-10-01' }
    expect(isLoanOverdue(loan, '2026-10-02')).toBe(true)
    expect(isLoanOverdue(loan, '2026-10-01')).toBe(false)
    expect(isLoanOverdue({ ...loan, balanceCents: 0 }, '2026-10-02')).toBe(false)
    expect(isLoanOverdue({ ...loan, writtenOff: true }, '2026-10-02')).toBe(false)
    expect(isLoanOverdue({ ...loan, expectedReturnDate: null }, '2026-10-02')).toBe(false)
  })
})

describe('phones and WhatsApp', () => {
  it.each([
    ['+593 99 123 4567', '+593991234567'],
    ['+1 (555) 123-4567', '+15551234567'],
    ['00593991234567', '+593991234567'],
    ['+34.612.345.678', '+34612345678'],
  ])('normalizes %s', (raw, phone) => {
    expect(normalizePhone(raw)).toBe(phone)
  })

  it.each(['099 123 4567', '991234567', '+0991234567', '+593', 'abc', ''])(
    'rejects %s without a country code',
    (raw) => {
      expect(normalizePhone(raw)).toBeNull()
    },
  )

  it('builds a wa.me link with the text encoded', () => {
    expect(whatsappUrl('+593991234567', 'Hola Ana, ¿y los $20?')).toBe(
      'https://wa.me/593991234567?text=Hola%20Ana%2C%20%C2%BFy%20los%20%2420%3F',
    )
  })
})

describe('net worth with debts and loans', () => {
  it('subtracts what is owed and adds what others owe', () => {
    const accounts = [{ balanceCents: 150_000, includeInNetWorth: true, archived: false }]
    expect(netWorthCents(accounts, { owedCents: 40_000, owedToUserCents: 5_000 })).toBe(115_000)
  })
})

describe('module requirements', () => {
  it('asks for finances with debts', () => {
    expect(missingModuleRequirement(['debts'])).toEqual({ module: 'debts', required: 'finances' })
    expect(missingModuleRequirement(['finances', 'debts'])).toBeNull()
    expect(missingModuleRequirement(['commission'])).toBeNull()
  })
})

describe('schemas', () => {
  const debt = {
    name: 'Préstamo del auto',
    type: 'vehicle',
    openingBalanceCents: 1_200_000,
    openingDate: '2026-10-01',
    annualRateBp: 1450,
    installmentCents: 45_000,
    paymentFrequency: 'monthly',
  }

  it('takes a debt with only the required fields', () => {
    expect(formErrors(debtInputSchema, debt)).toBeNull()
    expect(formErrors(debtInputSchema, { ...debt, installmentCents: null })).toBeNull()
  })

  it.each([
    ['a card', { type: 'card' }],
    ['a zero balance', { openingBalanceCents: 0 }],
    ['a negative rate', { annualRateBp: -1 }],
    ['a rate over 1000 %', { annualRateBp: 100_001 }],
    ['an unknown frequency', { paymentFrequency: 'daily' }],
    ['an unknown field', { color: 'red' }],
  ])('rejects a debt with %s', (_case, override) => {
    expect(formErrors(debtInputSchema, { ...debt, ...override })).not.toBeNull()
  })

  it('keeps the interest of a payment within its amount', () => {
    const payment = {
      date: '2026-10-08',
      amountCents: 10_000,
      interestCents: 2_000,
      accountId: ACCOUNT,
    }
    expect(formErrors(debtPaymentInputSchema, payment)).toBeNull()
    expect(formErrors(debtPaymentInputSchema, { ...payment, interestCents: 10_001 })).toEqual({
      interestCents: ['El interés no puede ser mayor que el pago.'],
    })
  })

  it('takes adjustments either way, but not zero', () => {
    const adjustment = { date: '2026-10-08', amountCents: -500, reason: 'Estado de cuenta' }
    expect(formErrors(debtAdjustmentInputSchema, adjustment)).toBeNull()
    expect(formErrors(debtAdjustmentInputSchema, { ...adjustment, amountCents: 0 })).not.toBeNull()
    expect(formErrors(debtAdjustmentInputSchema, { ...adjustment, reason: ' ' })).not.toBeNull()
  })

  it('wants a loan back after it was lent', () => {
    const loan = { contactId: CONTACT, amountCents: 5_000, date: '2026-10-08' }
    expect(formErrors(loanInputSchema, loan)).toBeNull()
    expect(
      formErrors(loanInputSchema, { ...loan, expectedReturnDate: '2026-10-07' }),
    ).toHaveProperty('expectedReturnDate')
    expect(
      formErrors(loanUpdateSchema, { date: '2026-10-08', expectedReturnDate: '2026-10-07' }),
    ).toHaveProperty('expectedReturnDate')
    expect(formErrors(loanUpdateSchema, {})).not.toBeNull()
  })

  it('takes a contact with or without a phone', () => {
    expect(formErrors(contactInputSchema, { name: 'Ana' })).toBeNull()
    expect(formErrors(contactInputSchema, { name: 'Ana', phone: '' })).toBeNull()
    expect(formErrors(contactInputSchema, { name: 'Ana', phone: '+593 99 123 4567' })).toBeNull()
    expect(formErrors(contactInputSchema, { name: 'Ana', phone: '0991234567' })).toHaveProperty(
      'phone',
    )
  })
})
