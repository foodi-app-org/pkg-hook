import type { Product } from 'typesdefs'

/** Represents the operational lifecycle of a parked POS order. */
export type PendingOrderStatus =
  | 'PENDING'
  | 'IN_PROGRESS'
  | 'COMPLETED'
  | 'CANCELLED'

/** Represents whether the local order has been synchronized with a backend. */
export type PendingOrderSyncStatus = 'LOCAL' | 'SYNCED' | 'ERROR'

/** Customer information captured with a parked sale. */
export interface PendingOrderCustomer {
  id: string | null
  name?: string
  document?: string
  phone?: string
  address?: string
}

/** Sale form values required to restore the current POS context. */
export interface PendingOrderValues {
  change: string
  cliId: string
  comment: string
  tableId: string
  valueDelivery: string
}

/** Immutable snapshot of the cart and metadata needed to resume a sale. */
export interface PendingOrder {
  id: string
  ticket: string
  status: PendingOrderStatus
  products: Product[]
  values: PendingOrderValues
  discountType?: string | null
  discountPercent: number
  discountAmount: number
  customer?: PendingOrderCustomer | null
  /** Optional cashier-facing label, e.g. "mesa 12" or "cliente vuelve". */
  reference?: string
  total: number
  /** Impuesto que se suma a los productos (decimal); solo lo conoce el carrito al guardar. */
  taxAdded?: string
  createdAt: string
  updatedAt: string
  syncStatus: PendingOrderSyncStatus
  /** Versión en el servidor (concurrencia optimista). */
  version?: number
  /** true si otro usuario la tiene en curso en otro dispositivo. */
  lockedByOther?: boolean
}

/** Data needed to create an order snapshot. */
export interface CreatePendingOrderParams {
  products: Product[]
  values: PendingOrderValues
  total: number
  /** Impuesto que se suma a los productos (decimal); solo lo conoce el carrito al guardar. */
  taxAdded?: string
  discountType?: string | null
  discountPercent?: number
  discountAmount?: number
  customer?: PendingOrderCustomer | null
  reference?: string
}

/** Editable fields for an existing pending order. */
export type PendingOrderChanges = Partial<
  Omit<PendingOrder, 'id' | 'ticket' | 'createdAt' | 'updatedAt' | 'syncStatus'>
>

/**
 * Adapter for persistence in an application backend.
 * The implementation should upsert by `order.id` to avoid duplicate records
 * when the cashier retries a failed synchronization.
 */
export interface PendingOrdersPersistence {
  save: (order: PendingOrder) => Promise<unknown>
}

/** Configuration for the pending orders hook. */
export interface UsePendingOrdersOptions {
  onError?: (message: string) => void
  /** Comercio de la sesión: habilita el tiempo real entre dispositivos. */
  storeId?: string | null
  /** Cookie heredada a migrar a la base de datos (una sola vez). */
  storageKey?: string
  /** Cada cuánto refrescar para ver órdenes de otros dispositivos (ms). */
  pollInterval?: number
}
