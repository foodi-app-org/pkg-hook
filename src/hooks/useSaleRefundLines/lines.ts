import { isInboxBreakdownVerified } from '../useManageNewOrder/financial'
import { mapProductLines } from '../useManageNewOrder/productLine'

import type { InboxFinancialSnapshot } from '../useManageNewOrder/financial'
import type { SaleProductLine, SoldCartSnapshot } from '../useManageNewOrder/productLine'
import type { RefundLineBlockReason, RefundPreview, RefundPreviewLine, RefundRestockBlockReason } from '../useSaleRefunds'

export type RefundLineStateBlockReason = RefundLineBlockReason | 'UNMATCHED_LINE'

/** Refund state of one sold line. Structurally identical to `RefundLineState` of `pkg-components`. */
export interface RefundLineState {
  shoppingCartId: string
  soldQuantity: number
  returnedQuantity: number
  pendingQuantity: number
  remainingQuantity: number
  /** Amount still refundable for the remaining units, in minor units (`remainingMinor` of the preview). */
  refundableMinor?: string
  blockedReason?: RefundLineStateBlockReason
  blockedMessage?: string
  /** RESTOCK would fail for this line; the refund itself is still allowed. */
  restockBlockedReason?: RefundRestockBlockReason
  /** Disposition codes the line cannot use. */
  disabledDispositions?: readonly string[]
  dispositionHint?: string | null
}

const RESTOCK_HINTS: Record<RefundRestockBlockReason, string> = {
  STOCK_MISSING: 'Este producto no está en el inventario de este comercio: no se puede reintegrar. Elige otro destino para devolver el dinero.',
  STOCK_UNMANAGED: 'Este producto no controla inventario: no se puede reintegrar. Elige otro destino.'
}

/**
 * Disposition restriction of a line whose RESTOCK would fail.
 * @param reason - `restockBlockedReason` of the preview line.
 * @returns Fields to merge into the line state; empty when RESTOCK is allowed.
 */
function restockState (reason: RefundRestockBlockReason | null | undefined): Pick<RefundLineState, 'restockBlockedReason' | 'disabledDispositions' | 'dispositionHint'> {
  if (reason !== 'STOCK_MISSING' && reason !== 'STOCK_UNMANAGED') return {}

  return { restockBlockedReason: reason, disabledDispositions: ['RESTOCK'], dispositionHint: RESTOCK_HINTS[reason] }
}

/** Subset of `getOneSalesStore.data` read to build the lines. */
export interface RefundableSaleSnapshot {
  pCodeRef?: string | null
  shoppingCarts?: readonly (SoldCartSnapshot | null | undefined)[] | null
  financials?: InboxFinancialSnapshot | null
}

/** Sale-level amounts in minor units; null until a preview of this sale is loaded. */
export interface SaleRefundSummary {
  /** Still refundable now (after confirmed and pending refunds). */
  remainingRefundableMinor: string
  /** Original refundable base of the sale; not what is left. */
  originalRefundableMinor: string
  /** PENDING_EXTERNAL refund that blocks any new request for the whole sale; null if none. */
  pendingRefundId: string | null
}

export interface SaleRefundLinesResult {
  products: SaleProductLine[]
  lines: Record<string, RefundLineState>
  summary: SaleRefundSummary | null
}

const EMPTY: SaleRefundLinesResult = { products: [], lines: {}, summary: null }

/**
 * Indexes preview lines by cart id; duplicated ids are dropped (not guessable).
 * @param lines - Preview lines.
 * @returns Lines whose id appears exactly once.
 */
function uniqueLines (lines: readonly RefundPreviewLine[]): Map<string, RefundPreviewLine> {
  const unique = new Map<string, RefundPreviewLine>()
  const duplicated = new Set<string>()
  for (const line of lines) {
    if (duplicated.has(line.shoppingCartId)) continue
    if (unique.has(line.shoppingCartId)) {
      unique.delete(line.shoppingCartId)
      duplicated.add(line.shoppingCartId)
    } else {
      unique.set(line.shoppingCartId, line)
    }
  }

  return unique
}

/**
 * Refund state of a sold line from its preview line.
 * @param product - Presentation line (id = shoppingCartId).
 * @param line - Preview line with the same id, if any.
 * @returns State; UNMATCHED_LINE when the line cannot be tied to the preview.
 */
function lineState (product: SaleProductLine, line: RefundPreviewLine | undefined): RefundLineState {
  // Synthetic ids and count mismatches mean the preview line is not provably this cart.
  if (line === undefined || product.id.startsWith('recorded-line-') || product.quantity !== line.soldQuantity) {
    return {
      shoppingCartId: product.id,
      soldQuantity: product.quantity ?? 0,
      returnedQuantity: 0,
      pendingQuantity: 0,
      remainingQuantity: 0,
      blockedReason: 'UNMATCHED_LINE'
    }
  }
  const derived: RefundLineBlockReason | undefined = line.remainingQuantity > 0
    ? undefined
    : line.pendingQuantity > 0 ? 'PENDING_REFUND' : 'NO_REMAINING'
  const blockedReason = line.blockedReason ?? derived

  return {
    shoppingCartId: line.shoppingCartId,
    soldQuantity: line.soldQuantity,
    returnedQuantity: line.returnedQuantity,
    pendingQuantity: line.pendingQuantity,
    remainingQuantity: line.remainingQuantity,
    refundableMinor: line.remainingMinor,
    ...(blockedReason === undefined ? {} : { blockedReason }),
    ...restockState(line.restockBlockedReason)
  }
}

/**
 * Crosses the sold carts with the refund preview. Nothing is crossed unless both the sale
 * and the preview belong to `saleReference`.
 * @param saleReference - Expected sale reference (pCodeRef).
 * @param sale - Loaded sale.
 * @param preview - Refund preview of the sale.
 * @returns Presentation lines and refund state per shoppingCartId.
 */
export function buildSaleRefundLines (
  saleReference: string,
  sale: RefundableSaleSnapshot | null | undefined,
  preview: RefundPreview | null | undefined
): SaleRefundLinesResult {
  const reference = saleReference.trim()
  if (reference === '' || !sale || sale.pCodeRef?.trim() !== reference) return EMPTY
  const financials = sale.financials ?? null
  const products = mapProductLines(sale.shoppingCarts ?? [], {
    verifiedLines: isInboxBreakdownVerified(financials) ? financials?.calculated?.lines ?? [] : []
  })
  if (!preview || preview.saleReference.trim() !== reference) return { products, lines: {}, summary: null }
  const previewLines = uniqueLines(preview.lines)
  const lines: Record<string, RefundLineState> = {}
  const counts = new Map<string, number>()
  for (const product of products) counts.set(product.id, (counts.get(product.id) ?? 0) + 1)
  // A cart id repeated in the sale cannot be tied to a single preview line.
  for (const product of products) lines[product.id] = lineState(product, counts.get(product.id) === 1 ? previewLines.get(product.id) : undefined)

  return {
    products,
    lines,
    summary: {
      remainingRefundableMinor: preview.remainingRefundableMinor,
      originalRefundableMinor: preview.refundableMerchandiseMinor,
      pendingRefundId: preview.pendingRefundId ?? null
    }
  }
}
