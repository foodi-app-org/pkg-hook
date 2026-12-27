import { gql } from '@apollo/client'

export const TABLE_SESSION_FIELDS = gql`
  fragment TableSessionFields on TableSession {
    sessionId
    tableId
    status
    guests
    clientId
    note
    version
    openedBy
    assignedTo
    openedAt
    updatedAt
    closedBy
    closedAt
    cancelReason
    saleId
    saleReference
    settledTotal
    orderCount
    itemCount
    consumedTotal
    paidTotal
    pendingTotal
    items {
      itemId
      orderNumber
      pId
      productName
      quantity
      unitPrice
      lineTotal
      extras { exPid name unitPrice quantity }
      optionals
      comment
      status
      addedBy
      addedAt
      voidedBy
      voidedAt
      voidReason
      productCategory
      product {
        pId
        pName
        pCode
        ProBarCode
        ProImage
        ProPrice
        ProDescuento
        ProDescription
        ProOutstanding
        measureUnit
        vat
        # TAX-3: el cobro de la mesa resuelve el impuesto con la misma regla del back.
        taxCode
        priceIncludesTax
        # H1: impuesto efectivo del back (categoría → actividad → tienda). D-13: source UNCLASSIFIED = sin clasificar.
        taxPreview { code included source }
        pState
        getOneTags { nameTag }
      }
    }
  }
`

export const TABLE_FLOOR = gql`
  ${TABLE_SESSION_FIELDS}
  query tableFloor {
    tableFloor {
      tableId
      tableName
      seats
      section
      tableState
      status
      layout
      restricted
      linkedTo { tableId tableName }
      session {
        ...TableSessionFields
        tables { tableId tableName }
      }
    }
  }
`

export const SAVE_FLOOR_LAYOUT = gql`
  mutation saveFloorLayout($tables: [FloorLayoutInput!]!) {
    saveFloorLayout(tables: $tables) { success message code saved }
  }
`

export const TABLE_SESSION = gql`
  ${TABLE_SESSION_FIELDS}
  query tableSession($sessionId: ID!) {
    tableSession(sessionId: $sessionId) { ...TableSessionFields }
  }
`

export const TABLE_SESSION_HISTORY = gql`
  ${TABLE_SESSION_FIELDS}
  query tableSessionHistory($tableId: ID, $limit: Int) {
    tableSessionHistory(tableId: $tableId, limit: $limit) { ...TableSessionFields }
  }
`

/** Who can take over a tab (names only; same grant as assignTableSession). */
export const TABLE_SESSION_ASSIGNEES = gql`
  query tableSessionAssignees {
    tableSessionAssignees { userId name }
  }
`

const result = (name: string, inputType: string) => gql`
  ${TABLE_SESSION_FIELDS}
  mutation ${name}($input: ${inputType}!) {
    ${name}(input: $input) {
      success
      message
      code
      details
      session { ...TableSessionFields }
    }
  }
`

export const OPEN_TABLE_SESSION = result('openTableSession', 'OpenTableSessionInput')
export const ADD_TABLE_SESSION_ITEMS = result('addTableSessionItems', 'AddTableSessionItemsInput')
export const VOID_TABLE_SESSION_ITEM = result('voidTableSessionItem', 'VoidTableSessionItemInput')
export const UPDATE_TABLE_SESSION = result('updateTableSession', 'UpdateTableSessionInput')
export const REQUEST_TABLE_BILL = result('requestTableBill', 'TableSessionVersionInput')
export const REOPEN_TABLE_SESSION = result('reopenTableSession', 'TableSessionVersionInput')
export const TRANSFER_TABLE_SESSION = result('transferTableSession', 'TransferTableSessionInput')
export const ASSIGN_TABLE_SESSION = result('assignTableSession', 'AssignTableSessionInput')
export const JOIN_TABLES = result('joinTables', 'JoinTablesInput')
export const UNLINK_TABLE = result('unlinkTable', 'UnlinkTableInput')
export const MOVE_TABLE_SESSION_ITEMS = result('moveTableSessionItems', 'MoveTableSessionItemsInput')
export const CANCEL_TABLE_SESSION = result('cancelTableSession', 'CancelTableSessionInput')
export const REPRICE_TABLE_SESSION = result('repriceTableSession', 'TableSessionVersionInput')

export const TABLE_ACTIVITY = gql`
  subscription tableActivity($storeId: String!) {
    tableActivity(storeId: $storeId) {
      eventId
      eventType
      storeId
      tableId
      sessionId
      saleId
      version
      occurredAt
      actorId
    }
  }
`

export const PRINT_TABLE_BILL = gql`
  mutation printTableBill($sessionId: ID!) {
    printTableBill(sessionId: $sessionId) { success message }
  }
`

export const PRINT_TABLE_ORDER = gql`
  mutation printTableOrder($sessionId: ID!, $orderNumber: Int!) {
    printTableOrder(sessionId: $sessionId, orderNumber: $orderNumber) { success message }
  }
`
