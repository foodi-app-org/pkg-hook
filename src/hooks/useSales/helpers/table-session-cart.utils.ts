import { filterSelectedOptionals } from './selected-optionals.utils'

/**
 * Turns the ACTIVE items of a table session (open tab) into POS cart products.
 *
 * The cart keys products by pId, so items of the same product coming from
 * different orders are merged: quantities add up, extras add up per exPid and
 * comments are joined. The backend settles the tab only if the sale's product
 * and extra quantities equal the tab's (aggregated the same way), so the cart
 * must not be edited before charging.
 */
export interface TableSessionCartItem {
  pId: string
  productName: string
  quantity: number
  unitPrice: string
  status: string
  comment?: string | null
  orderNumber?: number
  extras?: Array<{ exPid: string; name: string; unitPrice: string; quantity: number }> | null
  optionals?: unknown
}

export interface TableSessionCartProduct {
  pId: string
  pName: string
  unitPrice: number
  ProPrice: number
  ProQuantity: number
  oldQuantity: number
  free: false
  editing: false
  manageStock: false
  comment: string
  /** Same shape the POS sends for a selected extra (validated by the sale: pId and exState are required). */
  dataExtra: Array<{ pId: string; exPid: string; exState: number; extraName: string; extraPrice: number; quantity: number; newExtraPrice: number }>
  dataOptional: unknown[]
  /** Marks the line as coming from a table tab (the UI can lock edits). */
  fromTableSession: true
}

/**
 * Exact decimal string → number with 2 decimals (COP amounts never exceed safe integers).
 * @param value
 * @returns Cart products, one per product.
 */
const toAmount = (value: string): number => {
  const amount = Number(value)
  if (!Number.isFinite(amount)) throw new Error(`Importe inválido en la cuenta: ${value}`)

  return Math.round(amount * 100) / 100
}

export const tableSessionToCart = (items: readonly TableSessionCartItem[]): TableSessionCartProduct[] => {
  const byProduct = new Map<string, TableSessionCartProduct>()

  for (const item of items) {
    if (item.status !== 'ACTIVE') continue
    const unitPrice = toAmount(item.unitPrice)
    const current = byProduct.get(item.pId) ?? {
      pId: item.pId,
      pName: item.productName,
      unitPrice,
      ProPrice: 0,
      ProQuantity: 0,
      oldQuantity: 0,
      free: false,
      editing: false,
      manageStock: false,
      comment: '',
      dataExtra: [],
      dataOptional: [],
      fromTableSession: true
    } as TableSessionCartProduct
    current.ProQuantity += item.quantity
    current.oldQuantity = current.ProQuantity
    current.ProPrice = Math.round(unitPrice * current.ProQuantity * 100) / 100
    if (item.comment) current.comment = current.comment ? `${current.comment} · ${item.comment}` : item.comment
    for (const extra of item.extras ?? []) {
      const extraPrice = toAmount(extra.unitPrice)
      const existing = current.dataExtra.find(candidate => candidate.exPid === extra.exPid)
      if (existing) {
        existing.quantity += extra.quantity
        existing.newExtraPrice = Math.round(existing.extraPrice * existing.quantity * 100) / 100
      } else {
        current.dataExtra.push({
          // The extra belongs to this product and is active (it was validated against the catalog when ordered).
          pId: item.pId, exPid: extra.exPid, exState: 1, extraName: extra.name, extraPrice, quantity: extra.quantity,
          newExtraPrice: Math.round(extraPrice * extra.quantity * 100) / 100
        })
      }
    }
    if (Array.isArray(item.optionals)) current.dataOptional.push(...item.optionals)
    byProduct.set(item.pId, current)
  }

  return [...byProduct.values()]
}

/**
 * The inverse: POS cart products → items of a table order (addTableSessionItems).
 * Only selected extras (quantity ≥ 1) and selected optionals travel, exactly as the
 * sale payload does, so charging the tab later reproduces the same lines.
 * @param products - Cart products of the POS.
 * @returns Items ready for addTableSessionItems.
 */
export const cartToTableItems = (products: ReadonlyArray<{
  pId?: unknown
  ProQuantity?: unknown
  comment?: unknown
  dataExtra?: Array<{ exPid?: unknown; quantity?: unknown }> | null
  dataOptional?: unknown
}>): Array<{ pId: string; quantity: number; extras: Array<{ exPid: string; quantity: number }>; optionals: unknown[]; comment?: string }> =>
  products
    .filter(product => typeof product?.pId === 'string' && Number(product.ProQuantity) >= 1)
    .map(product => {
      const comment = typeof product.comment === 'string' ? product.comment.trim() : ''

      return {
        pId: String(product.pId),
        quantity: Math.trunc(Number(product.ProQuantity)),
        extras: (Array.isArray(product.dataExtra) ? product.dataExtra : [])
          .filter(extra => typeof extra?.exPid === 'string' && Number(extra.quantity) >= 1)
          .map(extra => ({ exPid: String(extra.exPid), quantity: Math.trunc(Number(extra.quantity)) })),
        optionals: filterSelectedOptionals(product.dataOptional as never) ?? [],
        ...(comment !== '' ? { comment } : {})
      }
    })
