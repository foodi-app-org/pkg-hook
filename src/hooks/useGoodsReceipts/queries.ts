import { gql } from '@apollo/client'

const RECEIPT_FIELDS = `
  id number thirdPartyId supplierName purchaseOrderId status receivedAt accountingDate notes cost createdBy reversedBy reversedAt reverseReason
  lines { id lineNo purchaseOrderLineId unitType unitId unitName qty unitCost cost qtyInvoiced qtyReturned lotCode expiresAt }
`

export const GET_GOODS_RECEIPTS = gql`
  query goodsReceipts($status: String, $thirdPartyId: ID, $purchaseOrderId: ID, $limit: Int, $offset: Int) {
    goodsReceipts(status: $status, thirdPartyId: $thirdPartyId, purchaseOrderId: $purchaseOrderId, limit: $limit, offset: $offset) { success message code total items { ${RECEIPT_FIELDS} } }
  }
`
export const GET_INVENTORY_VALUATIONS = gql`
  query inventoryValuations($units: [InventoryUnitInput!]!) {
    inventoryValuations(units: $units) { success message code items { unitType unitId qtyOnHand value averageCost costSource opened } }
  }
`
export const RECEIVE_GOODS = gql`
  mutation receiveGoods($idempotencyKey: String!, $input: GoodsReceiptInput!) {
    receiveGoods(idempotencyKey: $idempotencyKey, input: $input) { success message code receipt { ${RECEIPT_FIELDS} } }
  }
`
export const REVERSE_GOODS_RECEIPT = gql`
  mutation reverseGoodsReceipt($id: ID!, $reason: String!) {
    reverseGoodsReceipt(id: $id, reason: $reason) { success message code receipt { ${RECEIPT_FIELDS} } }
  }
`
export const OPEN_INVENTORY_VALUATION = gql`
  mutation openInventoryValuation($idempotencyKey: String!, $lines: [InventoryOpeningLineInput!]!) {
    openInventoryValuation(idempotencyKey: $idempotencyKey, lines: $lines) { success message code value units replayed }
  }
`
