export type TableOperationalStatus = 'AVAILABLE' | 'OCCUPIED' | 'PAYMENT_PENDING' | 'INACTIVE'
export type TableSessionStatus = 'OPEN' | 'PAYMENT_PENDING' | 'CLOSED' | 'CANCELLED'

export interface TableSessionItem {
  itemId: string
  orderNumber: number
  pId: string
  productName: string
  quantity: number
  unitPrice: string
  lineTotal: string
  extras: Array<{ exPid: string; name: string; unitPrice: string; quantity: number }>
  optionals?: unknown
  comment?: string | null
  status: 'ACTIVE' | 'VOID'
  addedBy: string
  addedAt: string
  voidedBy?: string | null
  voidedAt?: string | null
  voidReason?: string | null
}

export interface TableSession {
  __typename?: 'TableSession'
  sessionId: string
  tableId: string
  status: TableSessionStatus
  guests?: number | null
  clientId?: string | null
  note?: string | null
  version: number
  openedBy: string
  openedAt: string
  updatedAt: string
  closedBy?: string | null
  closedAt?: string | null
  cancelReason?: string | null
  saleId?: string | null
  saleReference?: string | null
  settledTotal?: string | null
  orderCount: number
  itemCount: number
  consumedTotal: string
  paidTotal: string
  pendingTotal: string
  items: TableSessionItem[]
}

export interface FloorTable {
  __typename?: 'FloorTable'
  tableId: string
  tableName: string
  seats?: number | null
  section?: string | null
  tableState: number
  status: TableOperationalStatus
  session: TableSession | null
  /** Saved floor-plan arrangement (meters/radians); null = automatic layout. */
  layout?: FloorLayout | null
}

export interface TableSessionResult {
  success: boolean
  message: string
  code?: string | null
  /** e.g. TABLE_STOCK_UNAVAILABLE: { unitType, unitId, name, requested, available, onHand, reserved } */
  details?: Record<string, unknown> | null
  session?: TableSession | null
}

export interface TableActivityEvent {
  eventId: string
  eventType: string
  storeId: string
  tableId?: string | null
  sessionId?: string | null
  saleId?: string | null
  version?: number | null
  occurredAt: string
  actorId?: string | null
}

export interface ChairPlacement { x: number; z: number; rotation: number }
export interface FloorLayout { x: number; z: number; rotation: number; chairs: ChairPlacement[] | null }
