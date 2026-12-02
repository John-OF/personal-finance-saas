import { MODULE_IDS, MODULE_REQUIREMENTS, type ModuleId } from '@pf/shared'

const MODULE_TEXTS: Record<ModuleId, { label: string; description: string }> = {
  finances: {
    label: 'Cuentas y movimientos',
    description:
      'Tus cuentas, gastos e ingresos del día a día, lo programado y el resumen del mes.',
  },
  commission: {
    label: 'Ingresos por comisión',
    description: 'Anota lo que haces cada día y calcula cuánto te toca el día de pago.',
  },
  debts: {
    label: 'Deudas y préstamos',
    description: 'Lo que debes, lo que te deben y cuándo terminas de pagar.',
  },
  savings: {
    label: 'Ahorro y metas',
    description: 'Fondo de emergencia, cuentas de ahorro y metas con sus aportes.',
  },
  budgets: {
    label: 'Presupuestos',
    description: 'Un tope por categoría cada mes, con aviso al 80 % y al 100 %.',
  },
  planning: {
    label: 'Planificación y reportes',
    description: 'Flujo de caja de los próximos meses, proyección a futuro y gráficos.',
  },
}

export const MODULES = MODULE_IDS.map((id) => ({ id, ...MODULE_TEXTS[id] }))

/**
 * Whether a module can be used: turned on, and so is the one it needs (debts needs finances). A
 * profile saved before that rule existed may have debts without finances; it stays hidden.
 */
export function moduleEnabled(enabledModules: readonly ModuleId[], id: ModuleId) {
  const required = MODULE_REQUIREMENTS[id]
  return enabledModules.includes(id) && (!required || enabledModules.includes(required))
}

/**
 * Turns a module on or off, keeping the requirements: turning debts on turns finances on, and
 * turning finances off turns debts off. Keeps the canonical order.
 */
export function toggleModule(enabledModules: readonly ModuleId[], id: ModuleId, on: boolean) {
  const next = new Set(enabledModules)
  if (on) {
    next.add(id)
    const required = MODULE_REQUIREMENTS[id]
    if (required) next.add(required)
  } else {
    next.delete(id)
    for (const [module, required] of Object.entries(MODULE_REQUIREMENTS)) {
      if (required === id) next.delete(module as ModuleId)
    }
  }
  return MODULE_IDS.filter((module) => next.has(module))
}

/** Modules that already have their own page; the rest are still to be built. */
const MODULE_PAGES: Partial<Record<ModuleId, string>> = { commission: '/commission' }

/**
 * Where the app opens: someone who only uses one module goes straight to it (plan §3), everyone
 * else starts at Inicio. (Choosing the start page is phase 9.)
 */
export function homePath(enabledModules: readonly ModuleId[]) {
  const [only] = enabledModules
  return enabledModules.length === 1 && only ? (MODULE_PAGES[only] ?? '/') : '/'
}
