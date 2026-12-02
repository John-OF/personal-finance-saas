import { Ellipsis } from 'lucide-react'
import { useState } from 'react'
import { matchPath, NavLink, useLocation } from 'react-router'
import type { NavItem } from './nav'

/** More than this and the last ones go under "Más": a phone fits about five. */
const MAX_ITEMS = 5

const itemClass = (active: boolean) =>
  `flex w-full flex-col items-center gap-1 py-2 text-xs ${
    active ? 'font-semibold text-primary' : 'text-muted-foreground'
  }`

/** The phone's navigation bar, at the bottom of the screen. */
export function BottomNav({ items }: { items: NavItem[] }) {
  const { pathname } = useLocation()
  // Where the menu was opened: going somewhere else closes it.
  const [openAt, setOpenAt] = useState<string | null>(null)
  const moreOpen = openAt === pathname
  const overflow = items.length > MAX_ITEMS
  const shown = overflow ? items.slice(0, MAX_ITEMS - 1) : items
  const more = overflow ? items.slice(MAX_ITEMS - 1) : []
  const inMore = more.some(({ to, end }) => matchPath({ path: to, end: end ?? false }, pathname))

  return (
    <nav
      aria-label="Secciones"
      className="fixed inset-x-0 bottom-0 border-t border-border bg-card pb-[env(safe-area-inset-bottom)] md:hidden"
    >
      {moreOpen && (
        <ul
          id="more-sections"
          className="absolute right-2 bottom-full mb-2 flex min-w-48 flex-col rounded-2xl border border-border bg-card p-1 shadow-lg"
        >
          {more.map(({ to, label, icon: Icon, end }) => (
            <li key={to}>
              <NavLink
                to={to}
                end={end ?? false}
                className={({ isActive }) =>
                  `flex items-center gap-3 rounded-xl px-3 py-3 ${
                    isActive ? 'font-semibold text-primary' : 'hover:bg-muted'
                  }`
                }
              >
                <Icon aria-hidden className="size-5" strokeWidth={1.75} />
                {label}
              </NavLink>
            </li>
          ))}
        </ul>
      )}
      <ul className="mx-auto flex max-w-md justify-around">
        {shown.map(({ to, label, icon: Icon, end }) => (
          <li key={to} className="flex-1">
            <NavLink to={to} end={end ?? false} className={({ isActive }) => itemClass(isActive)}>
              <Icon aria-hidden className="size-6" strokeWidth={1.75} />
              {label}
            </NavLink>
          </li>
        ))}
        {overflow && (
          <li className="flex-1">
            <button
              type="button"
              aria-expanded={moreOpen}
              aria-controls="more-sections"
              onClick={() => setOpenAt(moreOpen ? null : pathname)}
              className={itemClass(inMore || moreOpen)}
            >
              <Ellipsis aria-hidden className="size-6" strokeWidth={1.75} />
              Más
            </button>
          </li>
        )}
      </ul>
    </nav>
  )
}
