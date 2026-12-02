import type { Account, Transaction } from '@pf/shared'
import { ChevronDown } from 'lucide-react'
import { useState } from 'react'
import { capitalize, dayName, longDate } from '../../lib/labels'
import { useMoney } from '../../lib/use-money'

/**
 * The payments of a debt or the collections of a loan, newest first. A row opens to Editar /
 * Borrar, as in the list of transactions.
 */
export function MovementList({
  items,
  accounts,
  interestWord,
  onEdit,
  onDelete,
}: {
  items: Transaction[]
  accounts: Map<string, Account>
  /** "de interés" after the amount of interest. */
  interestWord: string
  onEdit: (item: Transaction) => void
  onDelete: (item: Transaction) => void
}) {
  const { money } = useMoney()
  const [open, setOpen] = useState<string | null>(null)

  return (
    <ul className="overflow-hidden rounded-2xl border border-border bg-card">
      {items.map((item) => {
        const isOpen = open === item.id
        const details = [
          accounts.get(item.accountId)?.name,
          item.interestCents > 0 ? `${money(item.interestCents)} ${interestWord}` : undefined,
          item.note || undefined,
        ].filter(Boolean)
        return (
          <li key={item.id} className="border-t border-dashed border-border first:border-t-0">
            <button
              type="button"
              aria-expanded={isOpen}
              onClick={() => setOpen(isOpen ? null : item.id)}
              className="grid min-h-14 w-full grid-cols-[1fr_auto_18px] items-center gap-3 py-2 pr-3.5 pl-4 text-left"
            >
              <span className="min-w-0">
                <span className="block truncate font-semibold">
                  {capitalize(dayName(item.date))} {longDate(item.date)}
                </span>
                {details.length > 0 && (
                  <span className="block truncate text-sm text-muted-foreground">
                    {details.join(' · ')}
                  </span>
                )}
              </span>
              <span className="text-right font-bold tabular-nums">{money(item.amountCents)}</span>
              <ChevronDown
                aria-hidden
                className={`size-[18px] text-muted-foreground transition-transform ${isOpen ? 'rotate-180' : ''}`}
              />
            </button>
            {isOpen && (
              <div className="flex gap-1.5 px-4 pb-3">
                <button
                  type="button"
                  onClick={() => {
                    setOpen(null)
                    onEdit(item)
                  }}
                  className="h-9 rounded-lg border border-border px-3 text-sm font-semibold hover:bg-muted"
                >
                  Editar
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setOpen(null)
                    onDelete(item)
                  }}
                  className="h-9 rounded-lg px-3 text-sm font-semibold text-destructive hover:bg-muted"
                >
                  Borrar
                </button>
              </div>
            )}
          </li>
        )
      })}
    </ul>
  )
}
