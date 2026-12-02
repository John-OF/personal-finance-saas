import { lazy, Suspense } from 'react'
import { BrowserRouter, Link, Outlet, Route, Routes } from 'react-router'
import { AdminOnly, AppLayout, GuestLayout, GuestOnly, ModuleOnly, SignedIn } from './app/layouts'
import { SessionProvider } from './app/SessionProvider'
import { AuthCard } from './components/ui/form'
import { ToastProvider } from './components/ui/toast'
import { AdminPage } from './features/admin/AdminPage'
import { ConfirmEmailPage } from './features/auth/ConfirmEmailPage'
import { ForgotPasswordPage } from './features/auth/ForgotPasswordPage'
import { LoginPage } from './features/auth/LoginPage'
import { ResetPasswordPage } from './features/auth/ResetPasswordPage'
import { SignupPage } from './features/auth/SignupPage'
import { CommissionLayout } from './features/commission/CommissionLayout'
import { HistoryView } from './features/commission/HistoryView'
import { PlanSettings } from './features/commission/PlanSettings'
import { WeekView } from './features/commission/WeekView'
import { AccountsPage } from './features/finances/AccountsPage'
import { CategoriesPage } from './features/finances/CategoriesPage'
import { TransactionsPage } from './features/finances/TransactionsPage'
import { HomePage } from './features/home/HomePage'
import { OnboardingPage } from './features/onboarding/OnboardingPage'
import { SettingsPage } from './features/settings/SettingsPage'

// Debts and loans load on first visit, in one chunk: users without the module never fetch it.
const debtsPages = () => import('./features/debts/pages')
const DebtsLayout = lazy(() => debtsPages().then((m) => ({ default: m.DebtsLayout })))
const DebtsPage = lazy(() => debtsPages().then((m) => ({ default: m.DebtsPage })))
const DebtDetailPage = lazy(() => debtsPages().then((m) => ({ default: m.DebtDetailPage })))
const LoansPage = lazy(() => debtsPages().then((m) => ({ default: m.LoansPage })))
const LoanDetailPage = lazy(() => debtsPages().then((m) => ({ default: m.LoanDetailPage })))
const ContactsPage = lazy(() => debtsPages().then((m) => ({ default: m.ContactsPage })))
const savingsPages = () => import('./features/savings/pages')
const SavingsPage = lazy(() => savingsPages().then((m) => ({ default: m.SavingsPage })))
const GoalDetailPage = lazy(() => savingsPages().then((m) => ({ default: m.GoalDetailPage })))
const BudgetsPage = lazy(() =>
  import('./features/budgets/BudgetsPage').then((m) => ({ default: m.BudgetsPage })),
)

const loading = <p className="text-muted-foreground">Cargando…</p>

// The Worker serves index.html for every path outside /api, so these routes work on reload.
// /auth/confirm and /auth/reset-password are the targets of the links in Supabase's emails
// (templates in supabase/email-templates).
export function App() {
  return (
    <SessionProvider>
      <ToastProvider>
        <AppRoutes />
      </ToastProvider>
    </SessionProvider>
  )
}

function AppRoutes() {
  return (
    <BrowserRouter>
      <Routes>
        <Route element={<SignedIn />}>
          <Route path="welcome" element={<OnboardingPage />} />
          <Route element={<AppLayout />}>
            <Route index element={<HomePage />} />
            <Route path="commission" element={<CommissionLayout />}>
              <Route index element={<WeekView />} />
              <Route path="history" element={<HistoryView />} />
              <Route path="settings" element={<PlanSettings />} />
            </Route>
            <Route
              path="debts"
              element={
                <ModuleOnly module="debts">
                  <Suspense fallback={loading}>
                    <DebtsLayout />
                  </Suspense>
                </ModuleOnly>
              }
            >
              <Route index element={<DebtsPage />} />
              <Route path=":debtId" element={<DebtDetailPage />} />
              <Route path="loans" element={<LoansPage />} />
              <Route path="loans/:loanId" element={<LoanDetailPage />} />
              <Route path="people" element={<ContactsPage />} />
            </Route>
            <Route
              path="savings"
              element={
                <ModuleOnly module="savings">
                  <Suspense fallback={loading}>
                    <Outlet />
                  </Suspense>
                </ModuleOnly>
              }
            >
              <Route index element={<SavingsPage />} />
              <Route path="goals/:goalId" element={<GoalDetailPage />} />
            </Route>
            <Route
              path="budgets"
              element={
                <ModuleOnly module="budgets">
                  <Suspense fallback={loading}>
                    <BudgetsPage />
                  </Suspense>
                </ModuleOnly>
              }
            />
            <Route
              path="transactions"
              element={
                <ModuleOnly module="finances">
                  <TransactionsPage />
                </ModuleOnly>
              }
            />
            <Route
              path="accounts"
              element={
                <ModuleOnly module="finances">
                  <AccountsPage />
                </ModuleOnly>
              }
            />
            <Route
              path="categories"
              element={
                <ModuleOnly module="finances">
                  <CategoriesPage />
                </ModuleOnly>
              }
            />
            <Route path="settings" element={<SettingsPage />} />
            <Route
              path="admin"
              element={
                <AdminOnly>
                  <AdminPage />
                </AdminOnly>
              }
            />
          </Route>
        </Route>
        <Route element={<GuestLayout />}>
          <Route
            path="login"
            element={
              <GuestOnly>
                <LoginPage />
              </GuestOnly>
            }
          />
          <Route
            path="signup"
            element={
              <GuestOnly>
                <SignupPage />
              </GuestOnly>
            }
          />
          <Route path="forgot-password" element={<ForgotPasswordPage />} />
          <Route path="auth/confirm" element={<ConfirmEmailPage />} />
          <Route path="auth/reset-password" element={<ResetPasswordPage />} />
          <Route path="*" element={<NotFound />} />
        </Route>
      </Routes>
    </BrowserRouter>
  )
}

function NotFound() {
  return (
    <AuthCard title="Página no encontrada">
      <Link to="/" className="text-sm text-link underline">
        Ir al inicio
      </Link>
    </AuthCard>
  )
}
