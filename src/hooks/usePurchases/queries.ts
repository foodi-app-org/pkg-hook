import { gql } from '@apollo/client'

const ORDER_FIELDS = `
  id number thirdPartyId supplierName status issueDate expectedDate notes currency subtotal tax total
  createdBy approvedBy approvedAt closedBy closedAt closeReason createdAt updatedAt
  lines { id lineNo unitType unitId unitName description qtyOrdered qtyReceived qtyInvoiced unitPrice taxCode base tax }
`
const SUPPLIER_PRODUCT_FIELDS = 'id thirdPartyId supplierName unitType unitId unitName supplierSku purchaseUnit conversionFactor lastCost preferred updatedAt'

export const GET_PURCHASE_ORDERS = gql`
  query purchaseOrders($status: String, $thirdPartyId: ID, $search: String, $overdueOnly: Boolean, $limit: Int, $offset: Int) {
    purchaseOrders(status: $status, thirdPartyId: $thirdPartyId, search: $search, overdueOnly: $overdueOnly, limit: $limit, offset: $offset) { success message code total items { ${ORDER_FIELDS} } }
  }
`
export const GET_PURCHASE_ORDER_SUMMARY = gql`
  query purchaseOrderSummary($thirdPartyId: ID, $search: String) {
    purchaseOrderSummary(thirdPartyId: $thirdPartyId, search: $search) {
      success message code summary { asOf total draft approved partiallyReceived received closed cancelled overdue }
    }
  }
`
export const GET_PURCHASE_ORDER = gql`
  query purchaseOrder($id: ID!) { purchaseOrder(id: $id) { success message code order { ${ORDER_FIELDS} } } }
`
export const GET_SUPPLIER_PRODUCTS = gql`
  query supplierProducts($thirdPartyId: ID, $unitType: String, $unitId: ID, $unitIds: [ID!], $search: String, $limit: Int, $offset: Int) {
    supplierProducts(thirdPartyId: $thirdPartyId, unitType: $unitType, unitId: $unitId, unitIds: $unitIds, search: $search, limit: $limit, offset: $offset) { success message code total items { ${SUPPLIER_PRODUCT_FIELDS} } }
  }
`
export const GET_SUPPLIER_PRODUCT_CANDIDATES = gql`
  query supplierProductCandidates($thirdPartyId: ID!, $search: String!, $mode: SupplierProductSearchMode!, $after: String, $categoryId: ID) {
    supplierProductCandidates(thirdPartyId: $thirdPartyId, search: $search, mode: $mode, after: $after, categoryId: $categoryId) {
      success message nextCursor items { id name sku barcode linked image categoryId categoryName }
    }
  }
`
export const CREATE_PURCHASE_ORDER = gql`
  mutation createPurchaseOrder($idempotencyKey: String!, $input: PurchaseOrderInput!) {
    createPurchaseOrder(idempotencyKey: $idempotencyKey, input: $input) { success message code order { ${ORDER_FIELDS} } }
  }
`
export const UPDATE_PURCHASE_ORDER = gql`
  mutation updatePurchaseOrder($id: ID!, $input: PurchaseOrderInput!, $expectedUpdatedAt: String) {
    updatePurchaseOrder(id: $id, input: $input, expectedUpdatedAt: $expectedUpdatedAt) { success message code order { ${ORDER_FIELDS} } }
  }
`
export const APPROVE_PURCHASE_ORDER = gql`
  mutation approvePurchaseOrder($id: ID!, $expectedUpdatedAt: String) { approvePurchaseOrder(id: $id, expectedUpdatedAt: $expectedUpdatedAt) { success message code order { id status approvedBy approvedAt updatedAt } } }
`
export const CANCEL_PURCHASE_ORDER = gql`
  mutation cancelPurchaseOrder($id: ID!, $reason: String!) { cancelPurchaseOrder(id: $id, reason: $reason) { success message code order { id status closeReason } } }
`
export const CLOSE_PURCHASE_ORDER = gql`
  mutation closePurchaseOrder($id: ID!, $reason: String!, $expectedUpdatedAt: String) { closePurchaseOrder(id: $id, reason: $reason, expectedUpdatedAt: $expectedUpdatedAt) { success message code order { id status closeReason } } }
`
export const UPSERT_SUPPLIER_PRODUCT = gql`
  mutation upsertSupplierProduct($input: SupplierProductInput!) { upsertSupplierProduct(input: $input) { success message code supplierProduct { ${SUPPLIER_PRODUCT_FIELDS} } } }
`
export const REMOVE_SUPPLIER_PRODUCT = gql`
  mutation removeSupplierProduct($id: ID!) { removeSupplierProduct(id: $id) { success message code } }
`

export const GET_PURCHASE_TREND = gql`
 query purchaseTrend($from: String!, $to: String!, $thirdPartyId: ID) {
  purchaseTrend(from: $from, to: $to, thirdPartyId: $thirdPartyId) { success message code total purchases credits items { date purchases credits net } }
 }
`
