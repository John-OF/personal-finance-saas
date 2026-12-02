import { z } from 'zod'
import { dateKeySchema } from './dates'
import {
  ADJUSTMENT_REASON_MAX_LENGTH,
  CONTACT_NAME_MAX_LENGTH,
  CONTACT_NOTE_MAX_LENGTH,
  DEBT_NAME_MAX_LENGTH,
  DEBT_NOTE_MAX_LENGTH,
  DEBT_TYPES,
  MAX_ANNUAL_RATE_BP,
  normalizePhone,
  PAYMENT_FREQUENCIES,
  type DebtType,
  type PaymentFrequency,
} from './debts'
import { TRANSACTION_NOTE_MAX_LENGTH } from './finance'
import type { Transaction } from './finance-contracts'
import { MAX_AMOUNT_CENTS } from './money'

/** Request and response shapes of /api/v1/contacts, debts and loans (plan §8). */

const nameSchema = (max: number) =>
  z
    .string()
    .trim()
    .min(1, { error: 'Ponle un nombre.' })
    .max(max, { error: `Usa como mucho ${max} caracteres.` })

const textSchema = (max: number) =>
  z
    .string()
    .trim()
    .max(max, { error: `Usa como mucho ${max} caracteres.` })

const amountSchema = z
  .int({ error: 'Escribe un monto.' })
  .min(1, { error: 'Escribe un monto mayor a cero.' })
  .max(MAX_AMOUNT_CENTS, { error: 'Ese monto es demasiado grande.' })

const rateSchema = z
  .int({ error: 'Escribe la tasa.' })
  .min(0, { error: 'La tasa no puede ser negativa.' })
  .max(MAX_ANNUAL_RATE_BP, { error: 'Esa tasa es demasiado alta.' })

const accountIdSchema = z.uuid({ error: 'Elige una de tus cuentas.' })

const nonEmpty = (update: object) => Object.keys(update).length > 0
const NOTHING_TO_SAVE = { error: 'No hay nada que guardar.' }

// Contacts

/** Empty to have none; anything else must carry the country code (see normalizePhone). */
const phoneSchema = z
  .string()
  .trim()
  .max(30, { error: 'Ese número es demasiado largo.' })
  .refine((value) => value === '' || normalizePhone(value) !== null, {
    error: 'Escribe el número con el código del país, por ejemplo +593 99 123 4567.',
  })

export const contactInputSchema = z.strictObject({
  name: nameSchema(CONTACT_NAME_MAX_LENGTH),
  phone: phoneSchema.optional(),
  note: textSchema(CONTACT_NOTE_MAX_LENGTH).optional(),
})
export type ContactInput = z.infer<typeof contactInputSchema>

export const contactUpdateSchema = contactInputSchema.partial().refine(nonEmpty, NOTHING_TO_SAVE)
export type ContactUpdate = z.infer<typeof contactUpdateSchema>

export interface Contact {
  id: string
  name: string
  /** International format (`+593991234567`), or null. */
  phone: string | null
  note: string
  /** Debts or loans point at it, so it cannot be deleted. */
  inUse: boolean
}

export interface ContactsResponse {
  /** By name. */
  contacts: Contact[]
}

// Debts

const debtFields = {
  name: nameSchema(DEBT_NAME_MAX_LENGTH),
  type: z.enum(DEBT_TYPES, { error: 'Elige el tipo de deuda.' }),
  /** Who is owed: a bank, a relative… */
  contactId: z.uuid({ error: 'Elige a quién le debes.' }).nullable(),
  /** What was owed on `openingDate`; payments and adjustments move it from there. */
  openingBalanceCents: amountSchema,
  openingDate: dateKeySchema,
  annualRateBp: rateSchema,
  /** Null when there is no fixed installment (common in informal debts). */
  installmentCents: amountSchema.nullable(),
  paymentFrequency: z.enum(PAYMENT_FREQUENCIES, { error: 'Elige cada cuánto pagas.' }),
  nextPaymentDate: dateKeySchema.nullable(),
  note: textSchema(DEBT_NOTE_MAX_LENGTH),
  /**
   * The account the borrowed money went into: recorded as a transaction that adds to it (not
   * income). Null when it did not go through an account, such as an old debt.
   */
  disbursementAccountId: accountIdSchema.nullable(),
}

export const debtInputSchema = z.strictObject({
  name: debtFields.name,
  type: debtFields.type,
  contactId: debtFields.contactId.optional(),
  openingBalanceCents: debtFields.openingBalanceCents,
  openingDate: debtFields.openingDate,
  annualRateBp: debtFields.annualRateBp,
  installmentCents: debtFields.installmentCents,
  paymentFrequency: debtFields.paymentFrequency,
  nextPaymentDate: debtFields.nextPaymentDate.optional(),
  note: debtFields.note.optional(),
  disbursementAccountId: debtFields.disbursementAccountId.optional(),
})
export type DebtInput = z.infer<typeof debtInputSchema>

export const debtUpdateSchema = z
  .strictObject({ ...debtFields, archived: z.boolean() })
  .partial()
  .refine(nonEmpty, NOTHING_TO_SAVE)
export type DebtUpdate = z.infer<typeof debtUpdateSchema>

export interface Debt {
  id: string
  name: string
  type: DebtType
  contactId: string | null
  openingBalanceCents: number
  openingDate: string
  annualRateBp: number
  installmentCents: number | null
  paymentFrequency: PaymentFrequency
  nextPaymentDate: string | null
  note: string
  archived: boolean
  disbursementAccountId: string | null
  /** Opening balance plus adjustments, minus what the payments took off it (plan §7.5). */
  balanceCents: number
  /** The payments without their interest. */
  paidPrincipalCents: number
  paidInterestCents: number
  /** Sum of the adjustments (positive: the debt grew). */
  adjustmentsCents: number
  paymentCount: number
  lastPaymentDate: string | null
}

export interface DebtsResponse {
  /** Not archived first, then by when they were created. */
  debts: Debt[]
}

export interface DebtAdjustment {
  id: string
  date: string
  /** Positive when the debt grew (interest charged, a new purchase), negative when it shrank. */
  amountCents: number
  reason: string
}

export interface DebtDetailResponse {
  debt: Debt
  /** Newest first. */
  payments: Transaction[]
  /** Newest first. */
  adjustments: DebtAdjustment[]
}

const paymentFields = {
  date: dateKeySchema,
  amountCents: amountSchema,
  /** The part of the amount that is interest: an expense; the rest lowers the debt. */
  interestCents: z
    .int({ error: 'Escribe el interés, o 0.' })
    .min(0, { error: 'El interés no puede ser negativo.' })
    .max(MAX_AMOUNT_CENTS, { error: 'Ese monto es demasiado grande.' }),
  accountId: accountIdSchema,
  note: textSchema(TRANSACTION_NOTE_MAX_LENGTH).optional(),
}

const interestWithinAmount = <T extends { amountCents: number; interestCents: number }>(
  schema: z.ZodType<T>,
) =>
  schema.refine(({ amountCents, interestCents }) => interestCents <= amountCents, {
    error: 'El interés no puede ser mayor que el pago.',
    path: ['interestCents'],
  })

/** A payment to a debt, new or edited. */
export const debtPaymentInputSchema = interestWithinAmount(
  z.strictObject({
    ...paymentFields,
    /** Moves the debt's next payment date one period forward. */
    advanceNextPayment: z.boolean().optional(),
  }),
)
export type DebtPaymentInput = z.infer<typeof debtPaymentInputSchema>

export const debtAdjustmentInputSchema = z.strictObject({
  date: dateKeySchema,
  amountCents: z
    .int({ error: 'Escribe un monto.' })
    .min(-MAX_AMOUNT_CENTS, { error: 'Ese monto es demasiado grande.' })
    .max(MAX_AMOUNT_CENTS, { error: 'Ese monto es demasiado grande.' })
    .refine((cents) => cents !== 0, { error: 'Escribe un monto distinto de cero.' }),
  reason: z
    .string()
    .trim()
    .min(1, { error: 'Escribe el motivo.' })
    .max(ADJUSTMENT_REASON_MAX_LENGTH, {
      error: `Usa como mucho ${ADJUSTMENT_REASON_MAX_LENGTH} caracteres.`,
    }),
})
export type DebtAdjustmentInput = z.infer<typeof debtAdjustmentInputSchema>

// Loans

const loanFields = {
  /** Who owes the money. */
  contactId: z.uuid({ error: 'Elige a quién le prestaste.' }),
  amountCents: amountSchema,
  date: dateKeySchema,
  expectedReturnDate: dateKeySchema.nullable(),
  annualRateBp: rateSchema,
  /** Null without agreed installments. */
  installmentCents: amountSchema.nullable(),
  paymentFrequency: z.enum(PAYMENT_FREQUENCIES, { error: 'Elige cada cuánto te paga.' }),
  note: textSchema(DEBT_NOTE_MAX_LENGTH),
  /**
   * The account the money came out of, recorded as a transaction (not an expense). Null when it
   * did not go through an account, such as an old loan.
   */
  accountId: accountIdSchema.nullable(),
}

const returnAfterLending = {
  error: 'La fecha de devolución no puede ser anterior al préstamo.',
  path: ['expectedReturnDate'],
}

export const loanInputSchema = z
  .strictObject({
    contactId: loanFields.contactId,
    amountCents: loanFields.amountCents,
    date: loanFields.date,
    expectedReturnDate: loanFields.expectedReturnDate.optional(),
    annualRateBp: loanFields.annualRateBp.optional(),
    installmentCents: loanFields.installmentCents.optional(),
    paymentFrequency: loanFields.paymentFrequency.optional(),
    note: loanFields.note.optional(),
    accountId: loanFields.accountId.optional(),
  })
  .refine(
    ({ date, expectedReturnDate }) => !expectedReturnDate || expectedReturnDate >= date,
    returnAfterLending,
  )
export type LoanInput = z.infer<typeof loanInputSchema>

/**
 * Changes to a loan. When both dates change they are checked here; when only one does, the API
 * checks it against the stored one.
 */
export const loanUpdateSchema = z
  .strictObject({
    ...loanFields,
    /** Incobrable: it stops counting as owed. False brings it back. */
    writtenOff: z.boolean(),
  })
  .partial()
  .refine(nonEmpty, NOTHING_TO_SAVE)
  .refine(
    ({ date, expectedReturnDate }) => !date || !expectedReturnDate || expectedReturnDate >= date,
    returnAfterLending,
  )
export type LoanUpdate = z.infer<typeof loanUpdateSchema>

export interface Loan {
  id: string
  contactId: string
  amountCents: number
  date: string
  expectedReturnDate: string | null
  annualRateBp: number
  installmentCents: number | null
  paymentFrequency: PaymentFrequency
  note: string
  accountId: string | null
  writtenOff: boolean
  /** The amount minus what the collections paid back of it. */
  balanceCents: number
  /** The collections without their interest. */
  collectedPrincipalCents: number
  collectedInterestCents: number
  collectionCount: number
  lastCollectionDate: string | null
}

export interface LoansResponse {
  /** Newest first. */
  loans: Loan[]
}

export interface LoanDetailResponse {
  loan: Loan
  /** Newest first. */
  collections: Transaction[]
}

/** Money a loan brought back, new or edited. */
export const loanCollectionInputSchema = interestWithinAmount(z.strictObject(paymentFields))
export type LoanCollectionInput = z.infer<typeof loanCollectionInputSchema>
