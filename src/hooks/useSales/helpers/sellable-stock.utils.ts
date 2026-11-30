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
