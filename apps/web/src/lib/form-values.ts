import { parseAmountToCents, type Account } from '@pf/shared'

/**
 * What an amount field holds: '' is "none", anything else must be a positive amount. Returns
 * `{ cents }` (null for none) or `{ error }` with the message for the field.
 */
export function readAmount(text: string, { required }: { required: boolean }) {
  if (text.trim() === '') {
    return required ? { error: 'Escribe un monto, por ejemplo 150 o 150,50.' } : { cents: null }
  }
  const cents = parseAmountToCents(text)
  if (cents === null || cents <= 0)
    return { error: 'Escribe un monto mayor a cero, por ejemplo 150 o 150,50.' }
  return { cents }
}

/** A yearly rate typed as a percentage ("18,5") into basis points; '' is 0 %. */
export function readRate(text: string) {
  if (text.trim() === '') return { bp: 0 }
  // Two decimals of a percentage are exactly basis points, as two decimals of money are cents.
  const bp = parseAmountToCents(text)
  if (bp === null || bp < 0) return { error: 'Escribe la tasa, por ejemplo 18 o 18,5.' }
  return { bp }
}

/** Open accounts, plus the one already chosen even if it was archived since. */
export const accountChoices = (accounts: readonly Account[], selected: string | null) =>
  accounts.filter((account) => !account.archived || account.id === selected)
