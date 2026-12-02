import type { DebtType, PaymentFrequency } from '@pf/shared'

export const DEBT_TYPE_LABELS: Record<DebtType, string> = {
  bank_loan: 'Préstamo bancario',
  informal: 'Informal (familia, amigos, fiado)',
  mortgage: 'Hipoteca',
  vehicle: 'Vehículo',
  student: 'Estudios',
  other: 'Otra',
}

/** "Cada" + this: the select of the forms. */
export const FREQUENCY_LABELS: Record<PaymentFrequency, string> = {
  monthly: 'Cada mes',
  semimonthly: 'Cada quincena',
  biweekly: 'Cada 2 semanas',
  weekly: 'Cada semana',
}

/** After an amount: "$100 al mes". */
export const PER_PERIOD: Record<PaymentFrequency, string> = {
  monthly: 'al mes',
  semimonthly: 'por quincena',
  biweekly: 'cada 2 semanas',
  weekly: 'a la semana',
}

/** "11 cuotas", "1 cuota". */
export const installments = (count: number) => (count === 1 ? '1 cuota' : `${count} cuotas`)

/** "18,5 %" from basis points, in the user's locale. */
export function percentText(bp: number, locale: string) {
  return new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 2 }).format(
    bp / 10_000,
  )
}

/** `1850` → `18,5`: a rate ready to edit. */
export const rateText = (bp: number, locale: string) =>
  (bp / 100).toLocaleString(locale, { useGrouping: false, maximumFractionDigits: 2 })

/** "1 año y 3 meses", "8 meses": how long the months add up to. */
export function monthsText(months: number) {
  const years = Math.floor(months / 12)
  const rest = months % 12
  const parts = [
    years > 0 ? (years === 1 ? '1 año' : `${years} años`) : '',
    rest > 0 ? (rest === 1 ? '1 mes' : `${rest} meses`) : '',
  ].filter(Boolean)
  return parts.length > 0 ? parts.join(' y ') : 'menos de un mes'
}
