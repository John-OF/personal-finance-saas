import { Suspense, useMemo } from 'react'
import { NavLink, Outlet, useLocation } from 'react-router'
import { useMe } from '../../app/me-context'
import { LoadError } from '../../components/ui/load-error'
import { useToday } from '../../lib/use-today'
import { useFinanceData } from '../finances/use-finance-data'
import type { DebtsState } from './debts-context'
import { useDebtsData } from './use-debts-data'

const tabClass = ({ isActive }: { isActive: boolean }) =>
  `flex h-10 items-center justify-center rounded-md text-sm font-semibold ${
    isActive ? 'bg-foreground text-background' : 'text-muted-foreground hover:text-foreground'
  }`

/** /debts and its pages (plan §3.5, §3.6): what the user owes, what they are owed, and to whom. */
export function DebtsLayout() {
  const { timezone } = useMe().me.profile
  const { pathname } = useLocation()
  // A debt's own page is still under "Debo".
  const inLoansOrPeople = /^\/debts\/(loans|people)(\/|$)/.test(pathname)
  const today = useToday(timezone)
  const debts = useDebtsData()
  const finance = useFinanceData()
  const { reload: reloadDebts } = debts
  const { reload: reloadFinance } = finance

  const state = useMemo<DebtsState | null>(
    () =>
      debts.data && finance.data
        ? {
            ...debts.data,
            finance: finance.data,
            today,
            reload: () => {
              reloadDebts()
              reloadFinance()
            },
          }
        : null,
    [debts.data, finance.data, today, reloadDebts, reloadFinance],
  )

  const error = debts.error ?? finance.error
  return (
    <div className="flex flex-col gap-4">
      <nav
        aria-label="Deudas y préstamos"
        className="grid grid-cols-3 gap-1 rounded-lg border border-border bg-card p-1"
      >
        <NavLink to="/debts" className={() => tabClass({ isActive: !inLoansOrPeople })}>
          Debo
        </NavLink>
        <NavLink to="/debts/loans" className={tabClass}>
          Me deben
        </NavLink>
        <NavLink to="/debts/people" className={tabClass}>
          Personas
        </NavLink>
      </nav>
      {error ? (
        <LoadError
          message={error}
          onRetry={() => {
            reloadDebts()
            reloadFinance()
          }}
        />
      ) : state ? (
        <Suspense fallback={<p className="text-muted-foreground">Cargando…</p>}>
          <Outlet context={state} />
        </Suspense>
      ) : (
        <p className="text-muted-foreground">Cargando…</p>
      )}
    </div>
  )
}
