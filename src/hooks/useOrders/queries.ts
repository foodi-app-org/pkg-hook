import { gql } from '@apollo/client'

export const GET_ALL_ORDER = gql`
query getAllOrderStoreFinal($idStore: ID, $search: String, $min: Int, $max: Int, $statusOrder: Int, $fromDate:  DateTime, $toDate:  DateTime) {
  getAllOrderStoreFinal(idStore: $idStore, search: $search, min: $min, max: $max, statusOrder: $statusOrder, toDate: $toDate,fromDate: $fromDate ) {
    pdpId
    idStore
    pCodeRef
    payId
    pPRecoger
    totalProductsPrice
    pSState
    pDatCre
    channel
    locationUser
    pDatMod
    getAllPedidoStore{
        pdpId
        pId
        idStore
        ShoppingCard
        pCodeRef
        pPStateP
        payId
        pPRecoger
        pDatCre
        pDatMod
        getAllShoppingCard {
          ShoppingCard
          comments
          cantProducts
          pId
        productFood{
          pId
          carProId
          colorId
          idStore
          pName
          ProPrice
          ProDescuento
          ProDescription
          ValueDelivery
          ProImage
          ProStar
          pState
          pDatCre
          pDatMod
        }
      }
    }
  }
}
`

/** Fields of one order on the board and the list (one fragment for every orders query). */
export const STORE_ORDER_BOARD_FIELDS = gql`
fragment StoreOrderBoardFields on StoreOrders {
    tableId
    tableSessionId
    table { tableId tableName section }
    change
    channel
    status
    createdAt
    boardStatusId
    pCodeRef
    settlement { state refundPending originalMinor confirmedRefundMinor pendingRefundMinor netMinor }
    itemsCount
    payId
    discountAmount
    tip
    valueDelivery
    boardColumnId
    idStore
    pdpId
    locationUser
    shoppingCartRefCode
    statusOrder {
      idStatus
      name
      description
      color
      backgroundColor
      priority
      state
      createdAt
      updatedAt
    }
    updatedAt
    totalProductsPrice
    netTotal
    unidProducts
    getUser {
      associateStore
      avatar
      createdAt
      id
      email
    }
}
`

export const GET_ALL_ORDER_FROM_STORE = gql`
query getAllSalesStore($fromDate: String, $toDate: String, $search: String, $channel: Int, $tableId: ID) {
  getAllSalesStore(fromDate: $fromDate, toDate: $toDate, search: $search, channel: $channel, tableId: $tableId) {
    ...StoreOrderBoardFields
  }
}
${STORE_ORDER_BOARD_FIELDS}
`

/**
 * Orders board paged in SQL on the server (global across quarterly partitions): exact counts
 * per column and one page per entry of `pages` (one per board column, or one for the list).
 */
export const GET_SALES_STORE_BOARD = gql`
query getSalesStoreBoard($fromDate: String!, $toDate: String!, $search: String, $channel: Int, $tableId: ID, $sort: SalesBoardSort, $pageSize: Int, $pages: [SalesBoardPageInput!]!) {
  getSalesStoreBoard(fromDate: $fromDate, toDate: $toDate, search: $search, channel: $channel, tableId: $tableId, sort: $sort, pageSize: $pageSize, pages: $pages) {
    counts { columnId count refundPending }
    unclassified { columnId count refundPending }
    pages {
      columnIds
      pagination { totalRecords totalPages currentPage }
      data { ...StoreOrderBoardFields }
    }
  }
}
${STORE_ORDER_BOARD_FIELDS}
`
