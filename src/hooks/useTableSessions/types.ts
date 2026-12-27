export type TableOperationalStatus = 'AVAILABLE' | 'OCCUPIED' | 'PAYMENT_PENDING' | 'INACTIVE'
export type TableSessionStatus = 'OPEN' | 'PAYMENT_PENDING' | 'CLOSED' | 'CANCELLED' | 'MERGED'

/** A table served by a tab (unificar mesas): its own table first, then the joined ones. */
export interface GroupTable { tableId: string; tableName: string }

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
  /** Category name of the line's product. */
  productCategory?: string | null
  /** Current catalog product (null when it no longer exists). */
  product?: TableSessionProduct | null
}

/** Catalog data of a tab line's product: what the cashier needs to identify and price it. */
export interface TableSessionProduct {
  pId: string
  pName?: string | null
  pCode?: string | null
  ProBarCode?: string | null
  ProImage?: string | null
  /** Current catalog price. */
  ProPrice?: number | null
  /** Price before the discount (struck-through); not a percentage. */
  ProDescuento?: number | null
  ProDescription?: string | null
  ProOutstanding?: number | null
  /** Unidad de medida del catálogo; null = sin indicar. */
  measureUnit?: string | null
  /** VAT percentage included in the price. */
  vat?: number | null
  /** TAX-3: categoría fiscal propia (null = hereda de la tienda). */
  taxCode?: string | null
  /** TAX-3: el precio incluye el impuesto (null = hereda de la tienda). */
  priceIncludesTax?: boolean | null
  /** H1: impuesto efectivo resuelto por el back (null con impuestos desactivados). */
  taxPreview?: { code?: string | null; included?: boolean | null; source?: string | null } | null
  pState?: number | null
  getOneTags?: { nameTag?: string | null } | null
}

export interface TableSession {
  __typename?: 'TableSession'
  sessionId: string
  /** Tables of the tab's group, own table first (only in the floor query). */
  tables?: GroupTable[] | null
  /** Tab this one was merged into (status MERGED). */
  mergedIntoSessionId?: string | null
  tableId: string
  status: TableSessionStatus
  guests?: number | null
  clientId?: string | null
  note?: string | null
  version: number
  openedBy: string
  /** Operational handler (null on legacy rows: openedBy). */
  assignedTo?: string | null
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
  /** Occupied by a tab another employee handles (no detail without tables.read_all). */
  restricted?: boolean
  /** Joined to another table's tab ('Unida a Mesa X'); its status and session are that tab's. */
  linkedTo?: GroupTable | null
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
