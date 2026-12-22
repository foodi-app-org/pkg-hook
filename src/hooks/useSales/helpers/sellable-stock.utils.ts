/**
 * Units a POS may still sell: the server's `availableStock` (on hand − committed to
 * open table tabs) when present, otherwise the physical `stock` (older payloads).
 * The backend re-validates every sale; this only blocks early with the same rule.
 * @param row - Product or extra row.
 * @param row.stock - Physical units.
 * @param row.availableStock - Units available for sale (server-computed).
 * @returns Units that can still be sold.
 */
export const sellableStock = (row: { stock?: unknown; availableStock?: unknown } | null | undefined): number => {
  const available = row?.availableStock
  if (typeof available === 'number' && Number.isFinite(available)) return Math.max(0, available)

  return Math.max(0, Number(row?.stock ?? 0) || 0)
}

/**
 * Quantity a line keeps when someone writes `requested`. Lowering it is always allowed, even if stock dropped
 * below the cart meanwhile; raising it stops at the limit.
 * @param requested - Quantity written.
 * @param current - Quantity the line has.
 * @param limit - Units the line may take.
 * @returns Quantity to apply.
 */
export const allowedQuantity = (requested: number, current: number, limit: number): number =>
  requested < current ? Math.max(0, requested) : Math.max(0, Math.min(requested, limit))

/**
 * Units that limit a sale line: without inventory control there is no limit (a dish cooked to
 * order is sold with 0 on hand). Same rule as the server: missing `manageStock` = controlled.
 * @param row - Product row.
 * @returns Sellable units, or Infinity when the product does not track units.
 */
export const saleLimit = (row: { manageStock?: unknown; stock?: unknown; availableStock?: unknown } | null | undefined): number =>
  row?.manageStock === false ? Infinity : sellableStock(row)
