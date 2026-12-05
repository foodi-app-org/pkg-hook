import { gql } from '@apollo/client'

export const CREATE_CLIENTS = gql`
mutation createClients ($input: IClients) {
  createClients(input: $input) {
   success
    message
    errors {
      path
      message
      type
      context {
        limit
        value
        label
        key
      }
    }
    data {
    cliId
    idStore
    idUser
    clState
    ClientAddress
    clientNumber
    ccClient
    gender
    clientLastName
    clientName
    default
    createAt
    updateAt
    }
  }
}
`
/** Campos de cliente que el frontend consume (contrato GraphQL vigente). */
const CLIENT_FIELDS = `
  cliId
  idStore
  idUser
  clState
  clientNumber
  ClientAddress
  ccClient
  gender
  clientLastName
  clientName
  default
  createAt
  updateAt
`

const CLIENT_ERROR_FIELDS = `
  path
  message
  type
`

export const DELETE_ONE_CLIENTS = gql`
mutation deleteClient($cliId: ID, $clState: Int!) {
  deleteClient(cliId: $cliId, clState: $clState) {
    success
    message
    code
    data { ${CLIENT_FIELDS} }
  }
}
`

export const SET_CLIENT_STATUS = gql`
mutation setClientStatus($cliId: ID!, $clState: Int!) {
  setClientStatus(cliId: $cliId, clState: $clState) {
    success
    message
    code
    data { ${CLIENT_FIELDS} }
  }
}
`

export const GET_ALL_CLIENTS = gql`
query getAllClients(
  $search: String
  $status: String
  $sort: String
  $withCounts: Boolean
  $fromDate: DateTime
  $toDate: DateTime
  $max: Int
  $page: Int
) {
  getAllClients(
    search: $search
    status: $status
    sort: $sort
    withCounts: $withCounts
    fromDate: $fromDate
    toDate: $toDate
    max: $max
    page: $page
  ) {
    success
    message
    data { ${CLIENT_FIELDS} }
    pagination {
      totalRecords
      totalPages
      currentPage
    }
    counts {
      active
      inactive
    }
    errors { ${CLIENT_ERROR_FIELDS} }
  }
}
`

export const GET_ONE_CLIENT = gql`
query getOneClients($cliId: ID) {
  getOneClients(cliId: $cliId) { ${CLIENT_FIELDS} }
}
`

export const EDIT_ONE_CLIENT = gql`
mutation editOneClient($input: IClients) {
  editOneClient(input: $input) {
    success
    message
    code
    data { ${CLIENT_FIELDS} }
  }
}
`

export const CREATE_SHOPPING_CARD = gql`
mutation  registerShoppingCard($input: IShoppingCard, $idSubArray: IID_SUB_ITEMS){
    registerShoppingCard(input: $input, idSubArray: $idSubArray){
      ShoppingCard
      id
      pId
      subProductsId
      ShoppingCardRefCode
      uuid
      discountCardProduct
      idUser
      cName
      idStore
      cState
      cDatCre
      cDatMod
      csDescription
      cantProducts
      comments
      # idSubArray
  }
}
`
export const CREATE_SHOPPING_CARD_TO_USER_STORE = gql`
mutation registerSalesStore(
  $input: [IShoppingCart]
  $id: ID
  $tableId: ID
  $discount: DiscountInput
  $idStore: ID
  $pCodeRef: String
  $change: Float
  $shoppingCartRefCode: String
  $payId: ID
  $pickUp: Int
  $totalProductsPrice: Float
  $valueDelivery: Float
  $idSubArray: IID_SUB_ITEMS
) {
  registerSalesStore(
    input: $input
    id: $id
    tableId: $tableId
    discount: $discount
    shoppingCartRefCode: $shoppingCartRefCode
    idStore: $idStore
    pCodeRef: $pCodeRef
    change: $change

    payId: $payId
    pickUp: $pickUp
    totalProductsPrice: $totalProductsPrice
    valueDelivery: $valueDelivery
    idSubArray: $idSubArray
  ) {
    success
    message
    errors {
      path
      message
      type
      context {
        limit
        value
        label
        key
        __typename
      }
    }
    data {
      pCodeRef
      idStore
      id
      channel
      payId
      pSState
      createdAt
      updatedAt
      unidProducts
      totalProductsPrice
      getOneStore {
        idStore
        cId
        dId
        catStore
        scheduleOpenAll
        dailyGoal
        deliveryTimeMinutes
      }
      getUser {
        id
        name
        email
        createdAt
        updatedAt
        __typename
      }
    }
  }
}
`
