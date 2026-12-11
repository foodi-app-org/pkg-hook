import { gql, useMutation, useQuery } from '@apollo/client'

import type { PurchaseResult } from '../usePurchases'

/** Referencia estable: `?? []` crearía un arreglo nuevo por render y dispararía efectos en bucle. */
const EMPTY_LIST: never[] = []

const PAYMENT_FIELDS = 'id number thirdPartyId supplierName method amount applied unapplied accountingDate reference status createdBy voidReason applications { id invoiceId invoiceNumber amount status }'

const GET_SUPPLIER_PAYMENTS = gql`
  query supplierPayments($thirdPartyId: ID, $limit: Int, $offset: Int) {
    supplierPayments(thirdPartyId: $thirdPartyId, limit: $limit, offset: $offset) { success message code total items { ${PAYMENT_FIELDS} } }
  }
`
const GET_SUPPLIER_PAYABLES = gql`
  query supplierPayables($asOf: String) {
    supplierPayables(asOf: $asOf) { success message code items { thirdPartyId supplierName current days1to30 days31to60 days61to90 over90 openInvoices advances ledgerPayable ledgerAdvances reconciled } }
  }
`
const PAY_SUPPLIER = gql`
  mutation paySupplier($idempotencyKey: String!, $input: SupplierPaymentInput!) { paySupplier(idempotencyKey: $idempotencyKey, input: $input) { success message code payment { ${PAYMENT_FIELDS} } } }
`
const APPLY_SUPPLIER_ADVANCE = gql`
  mutation applySupplierAdvance($paymentId: ID!, $idempotencyKey: String, $applications: [PaymentApplicationInput!]!) { applySupplierAdvance(paymentId: $paymentId, idempotencyKey: $idempotencyKey, applications: $applications) { success message code payment { ${PAYMENT_FIELDS} } } }
`
const VOID_SUPPLIER_PAYMENT = gql`
  mutation voidSupplierPayment($id: ID!, $reason: String!) { voidSupplierPayment(id: $id, reason: $reason) { success message code payment { ${PAYMENT_FIELDS} } } }
`

export interface SupplierPayment {
  id: string
  number: number
  thirdPartyId: string
  supplierName: string | null
  method: 'CASH' | 'BANK'
  amount: string
  applied: string
  unapplied: string
  accountingDate: string
  reference: string | null
  status: 'POSTED' | 'VOIDED'
  createdBy: string
  voidReason: string | null
  applications: Array<{ id: string, invoiceId: string, invoiceNumber: number | null, amount: string, status: string }>
}

export interface SupplierPayable {
  thirdPartyId: string
  supplierName: string | null
  current: string
  days1to30: string
  days31to60: string
  days61to90: string
  over90: string
  openInvoices: string
  advances: string
  ledgerPayable: string
  ledgerAdvances: string
  reconciled: boolean
}

export interface SupplierPaymentInput {
  thirdPartyId: string
  method: 'CASH' | 'BANK'
  amount: string
  sessionId?: string | null
  reference?: string | null
  applications?: Array<{ invoiceId: string, amount: string }> | null
}

export const useSupplierPayments = ({ thirdPartyId = null, limit = 50, offset = 0 }: { thirdPartyId?: string | null, limit?: number, offset?: number } = {}) => {
  const { data, loading, refetch } = useQuery(GET_SUPPLIER_PAYMENTS, { variables: { thirdPartyId, limit, offset }, fetchPolicy: 'cache-and-network' })
  return { items: (data?.supplierPayments?.items ?? EMPTY_LIST) as SupplierPayment[], total: Number(data?.supplierPayments?.total ?? 0), loading, refetch }
}

export const useSupplierPayables = (asOf?: string | null) => {
  const { data, loading, error, refetch } = useQuery(GET_SUPPLIER_PAYABLES, { variables: { asOf: asOf ?? null }, fetchPolicy: 'cache-and-network' })
  return { items: (data?.supplierPayables?.items ?? EMPTY_LIST) as SupplierPayable[], loading, errorMessage: error?.message ?? null, refetch }
}

export const useSupplierPaymentMutations = () => {
  const refetchQueries = ['supplierPayments', 'supplierPayables', 'supplierInvoices']
  const [pay, payState] = useMutation(PAY_SUPPLIER, { refetchQueries })
  const [apply, applyState] = useMutation(APPLY_SUPPLIER_ADVANCE, { refetchQueries })
  const [voidPayment, voidState] = useMutation(VOID_SUPPLIER_PAYMENT, { refetchQueries })
  type PaymentResult = PurchaseResult & { payment: SupplierPayment | null }
  return {
    paySupplier: async (idempotencyKey: string, input: SupplierPaymentInput) => (await pay({ variables: { idempotencyKey, input: {
      thirdPartyId: input.thirdPartyId, method: input.method, amount: input.amount, sessionId: input.sessionId ?? null, reference: input.reference ?? null,
      applications: (input.applications ?? []).map(item => ({ invoiceId: item.invoiceId, amount: item.amount }))
    } } })).data?.paySupplier as PaymentResult,
    applySupplierAdvance: async (paymentId: string, applications: Array<{ invoiceId: string, amount: string }>, idempotencyKey?: string) =>
      (await apply({ variables: { paymentId, applications, idempotencyKey } })).data?.applySupplierAdvance as PaymentResult,
    voidSupplierPayment: async (id: string, reason: string) => (await voidPayment({ variables: { id, reason } })).data?.voidSupplierPayment as PaymentResult,
    saving: payState.loading || applyState.loading || voidState.loading
  }
}
