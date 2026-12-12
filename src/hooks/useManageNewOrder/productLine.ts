import { formatMinor, productMinor } from 'exact-cart-totals'

import { recordedAmount as amount } from './financial'
import { borneByMerchant, buildLineFinancials, chargedTax, legacyRecordedVat, lineDiscountPercent } from './productFinancials'

import type { InboxCalculatedExtra, InboxCalculatedLine } from './financial'
import type { SaleProductFinancials } from './productFinancials'

export type { SaleProductFinancials } from './productFinancials'

/**
 * Presentation-ready sold line. It is structurally identical to the `OrderProductLine`
 * contract of `pkg-components`; every amount is an exact decimal string in major units.
 */
export interface SaleProductLine {
  id: string
  name: string
  reference: string | null
  image: string | null
  productId: string | null
  /** Estado actual del producto original en el catálogo (null: ya no existe o se desconoce). */
  catalogState?: number | null
  /** Descripción y código de barras registrados al vender. */
  description?: string | null
  barcode?: string | null
  catalog: 'available' | 'removed' | 'unknown'
  quantity: number | null
  unitPrice: string | null
  originalUnitPrice: string | null
  productTotal: string | null
  productOriginalTotal: string | null
  lineTotal: string | null
  verified: boolean
  courtesy: boolean
  note: string | null
  choiceGroups: { id: string, label: string, catalogOptionalId?: string | null, choices: { id: string, label: string, catalogId?: string | null }[] }[]
  extras: {
    id: string
    label: string
    quantity: number | null
    unitPrice: string | null
    gross: string | null
    net: string | null
    recorded: boolean
    catalogProductId: string | null
    catalogExtraId: string | null
    image: string | null
  }[]
  adjustments: { key: string, label: string, value: string, effect: 'ADD' | 'SUBTRACT' | 'INFO', percent?: number | null, rate?: number | null }[]
  financials?: SaleProductFinancials
}

export interface SoldExtraSnapshot {
  exPid?: string | null
  /** Complemento original del catálogo; `exPid` es el de la copia vendida. */
  catalogExtraId?: string | null
  /** Imagen vigente del complemento original (si existe). */
  extraImage?: string | null
  extraName?: string | null
  extraPrice?: number | string | null
  newExtraPrice?: number | string | null
  quantity?: number | null
}
export interface SoldSubOptionSnapshot {
  opSubExPid?: string | null
  /** Sub-opción original del catálogo; `opSubExPid` es el de la copia vendida. */
  catalogSubOptionalId?: string | null
  OptionalSubProName?: string | null
  check?: boolean | null
}
export interface SoldOptionSnapshot {
  opExPid?: string | null
  /** Opcional original del catálogo; `opExPid` es el de la copia vendida. */
  catalogOptionalId?: string | null
  OptionalProName?: string | null
  ExtProductFoodsSubOptionalAll?: (SoldSubOptionSnapshot | null)[] | null
}
export interface SoldCartSnapshot {
  shoppingCartId?: string | null
  pId?: string | null
  cantProducts?: number | string | null
  priceProduct?: number | string | null
  free?: boolean | number | string | null
  comments?: string | null
  products?: {
    pId?: string | null
    /** Producto original del catálogo; `pId` es el de la copia vendida y no existe en el catálogo. */
    catalogProductId?: string | null
    /** Estado actual del original: 1 activo, 0 desactivado, -1 archivado; null si ya no existe. */
    catalogState?: number | null
    pName?: string | null
    pCode?: string | null
    ProImage?: string | null
    ProDescription?: string | null
    ProBarCode?: string | null
    ProPrice?: number | string | null
    free?: boolean | number | string | null
    ExtProductFoodsAll?: (SoldExtraSnapshot | null)[] | null
    ExtProductFoodOptional?: (SoldOptionSnapshot | null)[] | null
  } | null
}

export interface MapProductLinesOptions {
  /** Only lines of a persisted, valid and verified breakdown. Anything else must not be passed. */
  verifiedLines?: readonly InboxCalculatedLine[]
  /** Name of a tax snapshot, without its rate: the rate is formatted by the presentation with the store's number format. */
  taxLabel?: (code: string, kind?: string) => string
  /** Converts a stored image reference to a URL. */
  resolveImage?: (value: unknown) => string | undefined
}

const TAX_NAMES: Record<string, string> = {
  IVA_EXENTO: 'IVA exento', IVA_EXCLUIDO: 'Excluido de IVA', NO_GRAVADO: 'No gravado', INC_BOLSA: 'Imp. bolsa'
}

/**
 * Default name for a line tax snapshot. The rate is not part of the text: it is formatted by the presentation.
 * @param code - Tax code recorded with the sale.
 * @param kind - Tax kind (percentage or per unit).
 * @returns A short name such as `IVA`.
 */
export function defaultTaxLabel (code: string, kind?: string): string {
  if (TAX_NAMES[code] !== undefined) return TAX_NAMES[code]
  if (kind === 'PER_UNIT') return code

  return code.split('_')[0] || code
}

/**
 * Stored reference → URL. Absolute and rooted URLs pass through; names use the image route.
 * @param value - Stored image reference.
 * @returns A usable URL or undefined when absent.
 */
export function defaultResolveImage (value: unknown): string | undefined {
  if (typeof value !== 'string' || value.trim() === '') return undefined
  const path = value.trim()
  if (/^https?:\/\//i.test(path) || (path.startsWith('/') && !path.startsWith('//'))) return path

  return `/api/images/${encodeURIComponent(path)}`
}

/**
 * Validates a recorded count.
 * @param value - Count from the sale snapshot.
 * @returns A non-negative integer or null.
 */
function quantity (value: unknown): number | null {
  if (typeof value === 'string' && value.trim() === '') return null
  const parsed = typeof value === 'string' ? Number(value) : value

  return typeof parsed === 'number' && Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : null
}

/**
 * Recorded unit price × recorded count, with the established money engine.
 * @param price - Historical unit price.
 * @param count - Recorded count.
 * @returns Exact decimal or null when it cannot be computed.
 */
function recordedTotal (price: unknown, count: number | null): string | null {
  if (price === null || price === undefined || count === null) return null
  try { return formatMinor(productMinor(price, count, 'half-up', 'recorded product')) } catch { return null }
}

const isPositive = (value: string | null): boolean => value !== null && !value.startsWith('-') && /[1-9]/.test(value)
const isFree = (value: unknown): boolean => value === true || value === 1 || value === '1' || value === 'true'
const text = (value: unknown, fallback: string): string => typeof value === 'string' && value.trim() !== '' ? value.trim() : fallback

/**
 * Join by id only: duplicated or missing identities are not guessable.
 * @param items - Items identified by `id`.
 * @returns Items whose id appears exactly once.
 */
function uniqueById<T extends { id: string }> (items: readonly (T | null | undefined)[] | null | undefined): Map<string, T> {
  const unique = new Map<string, T>()
  const duplicated = new Set<string>()
  for (const item of items ?? []) {
    if (!item?.id || duplicated.has(item.id)) continue
    if (unique.has(item.id)) {
      unique.delete(item.id)
      duplicated.add(item.id)
    } else {
      unique.set(item.id, item)
    }
  }

  return unique
}

/**
 * Maps sold carts to the shared presentation contract. Amounts are copied from the verified
 * calculation or from the recorded snapshot; nothing is reallocated or re-derived here
 * (except the display percentage of a line discount).
 * @param carts - Sold carts of the sale.
 * @param options - Verified lines and presentation hooks.
 * @returns One presentation line per cart.
 */
export function mapProductLines (carts: readonly (SoldCartSnapshot | null | undefined)[], options: MapProductLinesOptions = {}): SaleProductLine[] {
  const { verifiedLines = [], taxLabel = defaultTaxLabel, resolveImage = defaultResolveImage } = options
  const calculated = uniqueById(verifiedLines)
  const rows = carts.filter((cart): cart is SoldCartSnapshot => cart !== null && cart !== undefined)
  const cartIds = new Map<string, number>()
  for (const cart of rows) if (cart.shoppingCartId) cartIds.set(cart.shoppingCartId, (cartIds.get(cart.shoppingCartId) ?? 0) + 1)

  return rows.map((cart, index) => {
    const id = cart.shoppingCartId ?? `recorded-line-${index}`
    const count = quantity(cart.cantProducts)
    const product = cart.products ?? null
    const courtesy = isFree(cart.free ?? product?.free)
    const candidate = cartIds.get(id) === 1 ? calculated.get(id) : undefined
    // A verified aggregate is not authorization to attach a line to the wrong item.
    const line = candidate !== undefined && candidate.quantity === count && candidate.free === courtesy ? candidate : undefined

    const extrasById = uniqueById<InboxCalculatedExtra>(line?.extras)
    const sold = (product?.ExtProductFoodsAll ?? []).filter((extra): extra is SoldExtraSnapshot => extra !== null && extra !== undefined && extra.quantity !== 0)
    const occurrences = new Map<string, number>()
    for (const extra of sold) if (extra.exPid) occurrences.set(extra.exPid, (occurrences.get(extra.exPid) ?? 0) + 1)

    const commercialDiscount = line === undefined ? null : amount(line.commercialDiscountAmount)
    const adjustments: SaleProductLine['adjustments'] = []
    if (line !== undefined && commercialDiscount !== null && isPositive(commercialDiscount)) {
      adjustments.push({
        key: 'commercialDiscountAmount',
        label: 'Descuento comercial de la línea',
        value: commercialDiscount,
        effect: 'SUBTRACT',
        percent: lineDiscountPercent(line)
      })
    }
    // TAX: the line snapshot, never the current catalog.
    if (line?.tax !== null && line?.tax !== undefined) {
      const taxAmount = amount(line.tax.amount)
      const base = amount(line.tax.base)
      const merchant = borneByMerchant(line.tax, courtesy)
      if (taxAmount !== null) {
        adjustments.push({
          key: 'tax',
          label: `${taxLabel(line.tax.code, line.tax.kind)}${merchant ? ' (asumido por el comercio)' : line.tax.included ? ' (incluido)' : ''}`,
          value: taxAmount,
          effect: line.tax.included || merchant ? 'INFO' : 'ADD',
          rate: line.tax.kind === 'PERCENT' && TAX_NAMES[line.tax.code] === undefined ? Number(line.tax.rate) : null
        })
      }
      if (base !== null) adjustments.push({ key: 'tax-base', label: 'Base gravable', value: base, effect: 'INFO' })
    } else if (line !== undefined && isPositive(amount(line.vatAmount)) && (chargedTax(line, courtesy) === null || legacyRecordedVat(line, courtesy))) {
      // Only VAT the snapshots do not explain: the tax of the extras is already theirs.
      adjustments.push({ key: 'vatAmount', label: 'Impuestos', value: amount(line.vatAmount) as string, effect: 'INFO' })
    }

    const mappedExtras = sold.map((extra, extraIndex) => {
      const count = quantity(extra.quantity)
      const detail = extra.exPid && occurrences.get(extra.exPid) === 1 ? extrasById.get(extra.exPid) : undefined
      const match = detail !== undefined && detail.quantity === count ? detail : undefined

      return {
        id: `${extra.exPid ?? 'extra'}-${extraIndex}`,
        label: text(extra.extraName, 'Complemento registrado'),
        quantity: count,
        unitPrice: amount(extra.extraPrice),
        gross: match === undefined ? null : amount(match.gross),
        net: match !== undefined ? amount(match.net) : amount(extra.newExtraPrice) ?? recordedTotal(extra.extraPrice, count),
        recorded: match === undefined,
        catalogProductId: product?.catalogProductId ?? null,
        catalogExtraId: extra.catalogExtraId ?? null,
        image: resolveImage(extra.extraImage) ?? null,
        verified: match
      }
    })
    const financials = line === undefined
      ? undefined
      : buildLineFinancials({ line, quantity: count, courtesy, extras: mappedExtras, taxLabel })

    const originalProductTotal = line === undefined ? null : amount(line.originalProductTotal)
    const productNet = line === undefined ? null : amount(line.productNet)
    const productGross = line === undefined ? null : amount(line.productGross)

    return {
      id,
      name: text(product?.pName, 'Producto registrado'),
      reference: product?.pCode?.trim() || null,
      image: resolveImage(product?.ProImage) ?? null,
      productId: product?.catalogProductId ?? null,
      catalogState: product?.catalogState ?? null,
      description: product?.ProDescription?.trim() || null,
      barcode: product?.ProBarCode?.trim() || null,
      catalog: product === null ? 'removed' : product.catalogProductId ? 'available' : 'unknown',
      quantity: count,
      unitPrice: amount(cart.priceProduct),
      originalUnitPrice: amount(product?.ProPrice),
      productTotal: line !== undefined ? productNet : recordedTotal(cart.priceProduct, count),
      productOriginalTotal: isPositive(originalProductTotal) && (courtesy || productNet !== productGross) ? originalProductTotal : null,
      // Legacy lines without a verified breakdown have no authoritative total including extras.
      lineTotal: line !== undefined ? amount(line.netTotal) : null,
      verified: line !== undefined,
      courtesy,
      note: cart.comments?.trim() || null,
      choiceGroups: (product?.ExtProductFoodOptional ?? []).flatMap((group, groupIndex) => {
        if (group === null || group === undefined) return []
        const choices = (group.ExtProductFoodsSubOptionalAll ?? [])
          .filter((option): option is SoldSubOptionSnapshot => option !== null && option !== undefined && option.check !== false)
          .map((option, optionIndex) => ({ id: option.opSubExPid ?? `choice-${optionIndex}`, label: text(option.OptionalSubProName, 'Opción registrada'), catalogId: option.catalogSubOptionalId ?? null }))

        return choices.length > 0 ? [{ id: `group-${group.opExPid ?? groupIndex}`, label: text(group.OptionalProName, 'Opcionales'), catalogOptionalId: group.catalogOptionalId ?? null, choices }] : []
      }),
      extras: mappedExtras.map(extra => ({ id: extra.id, label: extra.label, quantity: extra.quantity, unitPrice: extra.unitPrice, gross: extra.gross, net: extra.net, recorded: extra.recorded, catalogProductId: extra.catalogProductId, catalogExtraId: extra.catalogExtraId, image: extra.image })),
      adjustments,
      financials
    }
  })
}
