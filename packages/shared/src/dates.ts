import { z } from 'zod'

/**
 * Business dates are `YYYY-MM-DD` strings (plan §7.2): the day the user sees, with no time and no
 * time-zone surprises. Arithmetic goes through UTC midnights, which have no daylight-saving gaps.
 */

const DATE_KEY = /^(\d{4})-(\d{2})-(\d{2})$/
const DAY_MS = 86_400_000

function toUtcMs(date: string) {
  const [, y, m, d] = DATE_KEY.exec(date) ?? []
  return Date.UTC(Number(y), Number(m) - 1, Number(d))
}

function fromUtcMs(ms: number) {
  return new Date(ms).toISOString().slice(0, 10)
}

/** A real calendar date written as `YYYY-MM-DD` (rejects 2026-02-30). */
export function isDateKey(value: unknown): value is string {
  return typeof value === 'string' && DATE_KEY.test(value) && fromUtcMs(toUtcMs(value)) === value
}

export function addDays(date: string, days: number) {
  return fromUtcMs(toUtcMs(date) + days * DAY_MS)
}

/** Days from `from` to `to` (negative when `to` is earlier). */
export function daysBetween(from: string, to: string) {
  return Math.round((toUtcMs(to) - toUtcMs(from)) / DAY_MS)
}

/** 0 = Sunday … 6 = Saturday, as in JavaScript and Postgres' `extract(dow)`. */
export function weekdayOf(date: string) {
  return new Date(toUtcMs(date)).getUTCDay()
}

/** Today's date in a time zone (the user's, from their profile), not the device's or the server's. */
export function todayIn(timeZone: string, now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now)
  const part = (type: string) => parts.find((p) => p.type === type)?.value ?? ''
  return `${part('year')}-${part('month')}-${part('day')}`
}

export const dateKeySchema = z.string().refine(isDateKey, { error: 'Elige una fecha válida.' })

const MONTH_KEY = /^\d{4}-(0[1-9]|1[0-2])$/

/** A month written as `YYYY-MM`. */
export function isMonthKey(value: unknown): value is string {
  return typeof value === 'string' && MONTH_KEY.test(value)
}

/** The month a date falls in. */
export const monthOf = (date: string) => date.slice(0, 7)

export function addMonths(month: string, months: number) {
  const index = Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1 + months
  return `${String(Math.floor(index / 12)).padStart(4, '0')}-${String((index % 12) + 1).padStart(2, '0')}`
}

/**
 * The same day `months` months later (or earlier). A day the target month does not have becomes
 * its last day: January 31 plus one month is February 28 (29 in a leap year).
 */
export function addMonthsToDate(date: string, months: number) {
  const target = addMonths(monthOf(date), months)
  const { to: lastDay } = monthRange(target)
  const day = Math.min(Number(date.slice(8, 10)), Number(lastDay.slice(8, 10)))
  return `${target}-${String(day).padStart(2, '0')}`
}

/** First and last day of a month. */
export function monthRange(month: string) {
  return { from: `${month}-01`, to: addDays(`${addMonths(month, 1)}-01`, -1) }
}

export const monthKeySchema = z.string().refine(isMonthKey, { error: 'Elige un mes válido.' })
