import { gql } from '@apollo/client'

const PENDING_SALE_FIELDS = `
  id
  ticket
  status
  reference
  customerName
  customerPhone
  customerDocument
  itemCount
  total
  snapshot
  version
  createdBy
  claimedBy
  lockedByOther
  saleReference
  createdAt
  updatedAt
`

/** Órdenes en espera activas del comercio (todas las del dispositivo y de los demás). */
export const GET_PENDING_SALES = gql`
  query pendingSales($statuses: [String!], $search: String, $limit: Int) {
    pendingSales(statuses: $statuses, search: $search, limit: $limit) {
      ${PENDING_SALE_FIELDS}
    }
  }
`

const RESULT = `
  success
  message
  code
  pendingSale { ${PENDING_SALE_FIELDS} }
`

export const SAVE_PENDING_SALE = gql`
  mutation savePendingSale($input: PendingSaleInput!) {
    savePendingSale(input: $input) { ${RESULT} }
  }
`

export const CLAIM_PENDING_SALE = gql`
  mutation claimPendingSale($id: ID!) {
    claimPendingSale(id: $id) { ${RESULT} }
  }
`

export const SET_PENDING_SALE_STATUS = gql`
  mutation setPendingSaleStatus($id: ID!, $status: String!) {
    setPendingSaleStatus(id: $id, status: $status) { ${RESULT} }
  }
`

export const SET_PENDING_SALE_REFERENCE = gql`
  mutation setPendingSaleReference($id: ID!, $reference: String, $expectedVersion: Int) {
    setPendingSaleReference(id: $id, reference: $reference, expectedVersion: $expectedVersion) { ${RESULT} }
  }
`

export const DELETE_PENDING_SALE = gql`
  mutation deletePendingSale($id: ID!) {
    deletePendingSale(id: $id) { ${RESULT} }
  }
`

/** Cambios de la lista de espera del comercio (READY al conectar y cada cambio confirmado). */
export const PENDING_SALES_ACTIVITY = gql`
  subscription pendingSalesActivity($storeId: String!) {
    pendingSalesActivity(storeId: $storeId) {
      eventId
      eventType
      storeId
      pendingSaleId
      ticket
      actorId
      occurredAt
    }
  }
`
