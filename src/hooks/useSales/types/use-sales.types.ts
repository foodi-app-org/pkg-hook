import type { SendNotificationFn, SetAlertBoxFn } from 'typesdefs'

/**
 * Payload delivered to `onSaleSuccess` once `registerSalesStore` resolves with
 * `success === true`. It lets the consumer drive the post-sale UX (e.g. show a
 * success modal) with an explicit signal instead of watching internal state.
 */
export interface SaleSuccessPayload {
  code: string | null;
  /** Total de la venta en centavos según el cobro del servidor; solo si la cerró un QR verificado. */
  saleTotalMinor?: string;
}

/**
 * Payload delivered to `onSaleRejected` when the server definitively rejects a controlled
 * cash-session charge. A rejection proves nothing was charged with that reference.
 */
export interface SaleRejectedPayload {
  reference: string;
  message: string | null;
}

export interface UseSalesProps {
  disabled?: boolean;
  router?: unknown;
  sendNotification?: SendNotificationFn;
  setAlertBox?: SetAlertBoxFn;
  /**
   * Optional callback fired only when a sale is registered successfully,
   * after the invoice/print modal has been closed. Backwards compatible:
   * existing consumers that don't pass it keep the current behavior.
   */
  onSaleSuccess?: (payload: SaleSuccessPayload) => void;
  /**
   * Optional callback fired once per definitive rejection of a controlled charge
   * (never for unknown outcomes or network failures). Backwards compatible.
   */
  onSaleRejected?: (payload: SaleRejectedPayload) => void;
}