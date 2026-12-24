import { gql, useMutation, useQuery } from '@apollo/client'

import type { PurchaseResult } from '../usePurchases'

/** Referencia estable: `?? []` crearía un arreglo nuevo por render y dispararía efectos en bucle. */
const EMPTY_LIST: never[] = []

const EXPENSE_FIELDS = `id number thirdPartyId supplierName docKind docLabel issueDate dueDate accountingDate paymentMode status subtotal tax deductible nonRecoverable total paid balance reference notes voidReason sessionId
  lines { categoryKey categoryLabel description amount tax deductible nonRecoverable } payments { id number method amount accountingDate reference sessionId }
  voidedPayments { id number method amount accountingDate voidReason }`

const GET_EXPENSE_CATEGORIES = gql`
  query expenseCategories { expenseCategories { success message code categories { key label description } } }
`
const GET_EXPENSES = gql`
  query expenses($from: String, $to: String, $categoryKey: String, $thirdPartyId: ID, $status: String, $limit: Int, $offset: Int) {
    expenses(from: $from, to: $to, categoryKey: $categoryKey, thirdPartyId: $thirdPartyId, status: $status, limit: $limit, offset: $offset) {
      success message code page { total items { ${EXPENSE_FIELDS} } }
    }
  }
`
const GET_EXPENSE_SUMMARY = gql`
  query expenseSummary($from: String!, $to: String!) {
    expenseSummary(from: $from, to: $to) { success message code summary { from to count total byCategory { categoryKey categoryLabel count amount } } }
  }
`
const REGISTER_EXPENSE = gql`
  mutation registerExpense($idempotencyKey: String!, $input: ExpenseInput!) { registerExpense(idempotencyKey: $idempotencyKey, input: $input) { success message code expense { ${EXPENSE_FIELDS} } } }
`
const PAY_EXPENSE = gql`
  mutation payExpense($idempotencyKey: String!, $expenseId: ID!, $input: ExpensePaymentInput!) { payExpense(idempotencyKey: $idempotencyKey, expenseId: $expenseId, input: $input) { success message code expense { ${EXPENSE_FIELDS} } } }
`
const VOID_EXPENSE = gql`
  mutation voidExpense($id: ID!, $reason: String!, $returnSessionId: ID, $paymentId: ID) { voidExpense(id: $id, reason: $reason, returnSessionId: $returnSessionId, paymentId: $paymentId) { success message code cashReturned expense { ${EXPENSE_FIELDS} } } }
`

export type ExpensePaymentMode = 'CASH' | 'BANK' | 'CREDIT'
export type ExpenseDocKind = 'ELECTRONIC_INVOICE' | 'SUPPORT_DOCUMENT' | 'EQUIVALENT_DOCUMENT' | 'POS_TICKET' | 'NO_DOCUMENT'

export interface ExpenseCategory { key: string, label: string, description: string }
export interface ExpenseLine { categoryKey: string, categoryLabel: string, description: string, amount: string, tax: string, deductible: string, nonRecoverable: string }
export interface ExpensePayment { id: string, number: number, method: 'CASH' | 'BANK', amount: string, accountingDate: string, reference: string | null, sessionId?: string | null }
export interface ExpenseVoidedPayment { id: string, number: number, method: 'CASH' | 'BANK', amount: string, accountingDate: string, voidReason: string | null }
export interface Expense {
  id: string
  number: number
  thirdPartyId: string | null
  supplierName: string | null
  docKind: ExpenseDocKind
  docLabel: string | null
  issueDate: string
  dueDate: string
  accountingDate: string
  paymentMode: ExpensePaymentMode
  status: 'POSTED' | 'VOIDED'
  subtotal: string
  tax: string
  deductible: string
  nonRecoverable: string
  total: string
  paid: string
  /** Saldo por pagar (solo gastos a crédito vigentes). */
  balance: string
  reference: string | null
  notes: string | null
  voidReason: string | null
  /** Caja de donde salió el efectivo; nulo si no fue en efectivo. */
  sessionId?: string | null
  lines: ExpenseLine[]
  payments: ExpensePayment[]
  /** Pagos anulados; ausente si el servidor es anterior. */
  voidedPayments?: ExpenseVoidedPayment[]
}
export interface ExpenseCategoryTotal { categoryKey: string, categoryLabel: string, count: number, amount: string }
export interface ExpenseSummary { from: string, to: string, count: number, total: string, byCategory: ExpenseCategoryTotal[] }

export interface ExpenseLineInput { categoryKey: string, description: string, amount: string, taxAmount?: string | null, taxTreatment?: 'DEDUCTIBLE' | 'NON_RECOVERABLE' | null }
export interface ExpenseInput {
  thirdPartyId?: string | null
  docKind: ExpenseDocKind
  docPrefix?: string | null
  docNumber?: string | null
  issueDate: string
  dueDate?: string | null
  accountingDate?: string | null
  paymentMode: ExpensePaymentMode
  sessionId?: string | null
  reference?: string | null
  notes?: string | null
  lines: ExpenseLineInput[]
}
export interface ExpensePaymentInput { amount: string, method: 'CASH' | 'BANK', sessionId?: string | null, reference?: string | null }

export const useExpenseCategories = () => {
  const { data, loading } = useQuery(GET_EXPENSE_CATEGORIES, { fetchPolicy: 'cache-first' })
  return { items: (data?.expenseCategories?.categories ?? EMPTY_LIST) as ExpenseCategory[], loading }
}

export interface ExpenseFilter { from?: string | null, to?: string | null, categoryKey?: string | null, thirdPartyId?: string | null, status?: string | null, limit?: number, offset?: number }

export const useExpenses = ({ from = null, to = null, categoryKey = null, thirdPartyId = null, status = null, limit = 50, offset = 0 }: ExpenseFilter = {}) => {
  const { data, loading, error, refetch } = useQuery(GET_EXPENSES, { variables: { from, to, categoryKey, thirdPartyId, status, limit, offset }, fetchPolicy: 'cache-and-network' })
  const result = data?.expenses
  return {
    items: (result?.page?.items ?? EMPTY_LIST) as Expense[],
    total: Number(result?.page?.total ?? 0),
    errorMessage: result?.success === false ? String(result.message) : (error?.message ?? null),
    loading,
    refetch
  }
}

export const useExpenseSummary = (from: string, to: string) => {
  const { data, loading, error, refetch } = useQuery(GET_EXPENSE_SUMMARY, { variables: { from, to }, fetchPolicy: 'cache-and-network' })
  const result = data?.expenseSummary
  return {
    summary: (result?.summary ?? null) as ExpenseSummary | null,
    errorMessage: result?.success === false ? String(result.message) : (error?.message ?? null),
    loading,
    refetch
  }
}

export const useExpenseMutations = () => {
  const refetchQueries = ['expenses', 'expenseSummary', 'supplierPayables']
  const [register, registerState] = useMutation(REGISTER_EXPENSE, { refetchQueries })
  const [pay, payState] = useMutation(PAY_EXPENSE, { refetchQueries })
  const [voidOne, voidState] = useMutation(VOID_EXPENSE, { refetchQueries })
  /** `cashReturned`: false si la caja ya había revertido ese efectivo y no volvió a entrar. */
  type ExpenseResult = PurchaseResult & { expense: Expense | null, cashReturned?: boolean | null }
  return {
    registerExpense: async (idempotencyKey: string, input: ExpenseInput) => (await register({ variables: { idempotencyKey, input: {
      thirdPartyId: input.thirdPartyId ?? null, docKind: input.docKind, docPrefix: input.docPrefix ?? null, docNumber: input.docNumber ?? null, issueDate: input.issueDate, dueDate: input.dueDate ?? null,
      accountingDate: input.accountingDate ?? null, paymentMode: input.paymentMode, sessionId: input.sessionId ?? null, reference: input.reference ?? null, notes: input.notes ?? null,
      lines: input.lines.map(line => ({ categoryKey: line.categoryKey, description: line.description, amount: line.amount, taxAmount: line.taxAmount || null, taxTreatment: line.taxTreatment ?? null }))
    } } })).data?.registerExpense as ExpenseResult,
    payExpense: async (idempotencyKey: string, expenseId: string, input: ExpensePaymentInput) => (await pay({ variables: { idempotencyKey, expenseId, input: {
      amount: input.amount, method: input.method, sessionId: input.sessionId ?? null, reference: input.reference ?? null
    } } })).data?.payExpense as ExpenseResult,
    /**
     * `returnSessionId`: caja abierta de quien anula cuando la original ya se cerró. `paymentId`: anula solo ese pago del gasto a crédito.
     * @param id Gasto que se anula.
     * @param reason Motivo de la anulación.
     * @param returnSessionId Caja abierta que recibe la devolución.
     * @param paymentId Pago concreto que se anula.
     * @returns Resultado de la anulación.
     */
    voidExpense: async (id: string, reason: string, returnSessionId?: string | null, paymentId?: string | null) => (await voidOne({ variables: { id, reason, returnSessionId: returnSessionId ?? null, paymentId: paymentId ?? null } })).data?.voidExpense as ExpenseResult,
    saving: registerState.loading || payState.loading || voidState.loading
  }
}
