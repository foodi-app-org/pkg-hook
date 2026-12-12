import { gql } from '@apollo/client'

const INVOICE_FIELDS = `
  id number thirdPartyId supplierName docKind docPrefix docNumber cufe issueDate dueDate accountingDate status
  subtotal tax deductible nonRecoverable total paid credited balance notes createdBy voidedBy voidedAt voidReason
  lines { id lineNo receiptLineId unitType unitId unitName qty unitPrice base taxCode destination tax deductible nonRecoverable deductReason provisional costAdjustment soldAdjustment }
`

export const GET_SUPPLIER_INVOICES = gql`
  query supplierInvoices($status: String, $thirdPartyId: ID, $onlyOpen: Boolean, $limit: Int, $offset: Int) {
    supplierInvoices(status: $status, thirdPartyId: $thirdPartyId, onlyOpen: $onlyOpen, limit: $limit, offset: $offset) { success message code total items { ${INVOICE_FIELDS} } }
  }
`
export const GET_PENDING_RECEIPT_LINES = gql`
  query pendingReceiptLines($thirdPartyId: ID!) {
    pendingReceiptLines(thirdPartyId: $thirdPartyId) { success message code items { receiptId receiptNumber receiptLineId unitType unitId unitName pending unitCost } }
  }
`
export const REGISTER_SUPPLIER_INVOICE = gql`
  mutation registerSupplierInvoice($idempotencyKey: String!, $input: SupplierInvoiceInput!) {
    registerSupplierInvoice(idempotencyKey: $idempotencyKey, input: $input) { success message code invoice { ${INVOICE_FIELDS} } }
  }
`
export const VOID_SUPPLIER_INVOICE = gql`
  mutation voidSupplierInvoice($id: ID!, $reason: String!) {
    voidSupplierInvoice(id: $id, reason: $reason) { success message code invoice { ${INVOICE_FIELDS} } }
  }
`
export const REGISTER_SUPPLIER_CREDIT_NOTE = gql`
  mutation registerSupplierCreditNote($idempotencyKey: String!, $input: SupplierCreditNoteInput!) {
    registerSupplierCreditNote(idempotencyKey: $idempotencyKey, input: $input) { success message code creditNote { id number total } }
  }
`
export const RETURN_GOODS_TO_SUPPLIER = gql`
  mutation returnGoodsToSupplier($idempotencyKey: String!, $receiptLineId: ID!, $qty: Int!, $reason: String!) {
    returnGoodsToSupplier(idempotencyKey: $idempotencyKey, receiptLineId: $receiptLineId, qty: $qty, reason: $reason) { success message code id number cost }
  }
`

export const REGISTER_DIRECT_PURCHASE = gql`
  mutation registerDirectPurchase($idempotencyKey: String!, $input: DirectPurchaseInput!) {
    registerDirectPurchase(idempotencyKey: $idempotencyKey, input: $input) { success message code invoice { ${INVOICE_FIELDS} } }
  }
`
