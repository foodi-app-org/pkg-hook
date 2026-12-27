import { minor, moneyNumber, productMinor } from 'exact-cart-totals'

import { effectiveTaxFields } from './line-tax.utils'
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
  /** Producto del catálogo: solo se usan sus campos fiscales (TAX-3) y su unidad de medida. */
  product?: { measureUnit?: string | null; taxCode?: string | null; priceIncludesTax?: boolean | null; taxPreview?: { code?: string | null; included?: boolean | null; source?: string | null } | null } | null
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
  /** Unidad de medida del catálogo; null = sin indicar. */
  measureUnit: string | null
  /** TAX-3: null = hereda de la tienda (se resuelve en useSales con withCartTaxes). */
  taxCode: string | null
  priceIncludesTax: boolean | null
  /** H1: impuesto efectivo del back (`taxPreview`); null = sin vista previa. */
  effectiveTaxCode: string | null
  effectiveTaxIncluded: boolean | null
  /** D-13: producto sin clasificación tributaria (aviso en el POS). */
  unclassifiedTax: boolean
}

/**
 * Exact decimal string → number with 2 decimals (COP amounts never exceed safe integers).
 * @param value
 * @returns Cart products, one per product.
 */
const toAmount = (value: string): number => {
  // MON-3: decimal exacto del motor (rechaza fracciones de centavo), nunca float × 100.
  try { return moneyNumber(minor(value, 'tableSession.unitPrice')) } catch { throw new Error(`Importe inválido en la cuenta: ${value}`) }
}
/**
 * Precio × cantidad exacto en minor (sin error binario).
 * @param unitPrice precio unitario con máximo 2 decimales.
 * @param quantity cantidad entera.
 * @returns importe de la línea.
 */
const lineAmount = (unitPrice: number, quantity: number): number =>
  moneyNumber(productMinor(unitPrice, quantity, 'reject', 'tableSession.line'))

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
      fromTableSession: true,
      measureUnit: item.product?.measureUnit ?? null,
      taxCode: item.product?.taxCode ?? null,
      priceIncludesTax: item.product?.priceIncludesTax ?? null,
      ...effectiveTaxFields(item.product)
    } as TableSessionCartProduct
    current.ProQuantity += item.quantity
    current.oldQuantity = current.ProQuantity
    current.ProPrice = lineAmount(unitPrice, current.ProQuantity)
    if (item.comment) current.comment = current.comment ? `${current.comment} · ${item.comment}` : item.comment
    for (const extra of item.extras ?? []) {
      const extraPrice = toAmount(extra.unitPrice)
      const existing = current.dataExtra.find(candidate => candidate.exPid === extra.exPid)
      if (existing) {
        existing.quantity += extra.quantity
        existing.newExtraPrice = lineAmount(existing.extraPrice, existing.quantity)
      } else {
        current.dataExtra.push({
          // The extra belongs to this product and is active (it was validated against the catalog when ordered).
          pId: item.pId, exPid: extra.exPid, exState: 1, extraName: extra.name, extraPrice, quantity: extra.quantity,
          newExtraPrice: lineAmount(extraPrice, extra.quantity)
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
  stockOrigin?: string | null
}>): Array<{ pId: string; quantity: number; extras: Array<{ exPid: string; quantity: number }>; optionals: unknown[]; comment?: string; stockOrigin?: string }> =>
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
        ...(comment !== '' ? { comment } : {}),
        ...(product.stockOrigin ? { stockOrigin: product.stockOrigin } : {})
      }
    })
