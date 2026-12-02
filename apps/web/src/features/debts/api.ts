import type {
  Contact,
  ContactInput,
  ContactsResponse,
  ContactUpdate,
  Debt,
  DebtAdjustment,
  DebtAdjustmentInput,
  DebtDetailResponse,
  DebtInput,
  DebtPaymentInput,
  DebtsResponse,
  DebtUpdate,
  Loan,
  LoanCollectionInput,
  LoanDetailResponse,
  LoanInput,
  LoansResponse,
  LoanUpdate,
  Transaction,
} from '@pf/shared'
import { api } from '../../lib/api'

/**
 * Typed calls to /api/v1/contacts, debts and loans (apps/api/src/modules/{contacts,debts,loans}).
 * Payments and collections are deleted and restored through financeApi, like any transaction.
 */
export const debtsApi = {
  contacts: () => api<ContactsResponse>('/contacts'),
  createContact: (input: ContactInput) =>
    api<Contact>('/contacts', { method: 'POST', body: input }),
  updateContact: (contactId: string, update: ContactUpdate) =>
    api<Contact>(`/contacts/${contactId}`, { method: 'PATCH', body: update }),
  deleteContact: (contactId: string) =>
    api<undefined>(`/contacts/${contactId}`, { method: 'DELETE' }),

  debts: () => api<DebtsResponse>('/debts'),
  debt: (debtId: string) => api<DebtDetailResponse>(`/debts/${debtId}`),
  createDebt: (input: DebtInput) => api<Debt>('/debts', { method: 'POST', body: input }),
  updateDebt: (debtId: string, update: DebtUpdate) =>
    api<Debt>(`/debts/${debtId}`, { method: 'PATCH', body: update }),
  deleteDebt: (debtId: string) => api<undefined>(`/debts/${debtId}`, { method: 'DELETE' }),
  createPayment: (debtId: string, input: DebtPaymentInput) =>
    api<Transaction>(`/debts/${debtId}/payments`, { method: 'POST', body: input }),
  updatePayment: (debtId: string, transactionId: string, input: DebtPaymentInput) =>
    api<Transaction>(`/debts/${debtId}/payments/${transactionId}`, { method: 'PUT', body: input }),
  createAdjustment: (debtId: string, input: DebtAdjustmentInput) =>
    api<DebtAdjustment>(`/debts/${debtId}/adjustments`, { method: 'POST', body: input }),
  deleteAdjustment: (debtId: string, adjustmentId: string) =>
    api<undefined>(`/debts/${debtId}/adjustments/${adjustmentId}`, { method: 'DELETE' }),

  loans: () => api<LoansResponse>('/loans'),
  loan: (loanId: string) => api<LoanDetailResponse>(`/loans/${loanId}`),
  createLoan: (input: LoanInput) => api<Loan>('/loans', { method: 'POST', body: input }),
  updateLoan: (loanId: string, update: LoanUpdate) =>
    api<Loan>(`/loans/${loanId}`, { method: 'PATCH', body: update }),
  deleteLoan: (loanId: string) => api<undefined>(`/loans/${loanId}`, { method: 'DELETE' }),
  createCollection: (loanId: string, input: LoanCollectionInput) =>
    api<Transaction>(`/loans/${loanId}/collections`, { method: 'POST', body: input }),
  updateCollection: (loanId: string, transactionId: string, input: LoanCollectionInput) =>
    api<Transaction>(`/loans/${loanId}/collections/${transactionId}`, {
      method: 'PUT',
      body: input,
    }),
}
