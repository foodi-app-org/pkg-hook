import { moneyNumber, productMinor } from 'exact-cart-totals'

import { effectiveTaxFields } from './line-tax.utils'

export const PRICING_CHANGED_MESSAGE = 'Los impuestos o precios cambiaron; revisa el total y vuelve a cobrar'

/**
 * H7: el back rechazó la venta porque el total del POS no cuadra con el que recalcula
 * (`pricing.mismatch`: catálogo, impuesto efectivo o domicilio cambiaron desde que se cargaron).
 * @param errors `errors[]` de `registerSalesStore`.
 * @returns true si hay que refrescar catálogo e impuestos antes de reintentar.
 */
export const isPricingMismatch = (errors: ReadonlyArray<{ type?: string | null } | null> | null | undefined): boolean =>
  Array.isArray(errors) && errors.some(error => error?.type === 'pricing.mismatch')

export type FreshProduct = { ProPrice?: unknown; pName?: string | null; taxPreview?: { code?: string | null; included?: boolean | null; source?: string | null } | null } | null | undefined

export interface PriceChange { pId: string; pName: string; from: number; to: number }

type RefreshableLine = {
  pId?: unknown
  pName?: string | null
  unitPrice?: unknown
  ProPrice?: unknown
  ProQuantity?: unknown
  free?: boolean
  effectiveTaxCode?: string | null
  effectiveTaxIncluded?: boolean | null
  unclassifiedTax?: boolean
}

const freshUnitPrice = (product: FreshProduct): number | null => {
  const value = Number(product?.ProPrice)
  return Number.isFinite(value) && value >= 0 ? value : null
}

/**
 * Refresca cada línea con el producto recién consultado (`productFoodsOne`): impuesto efectivo y precio
 * unitario. N15: si el precio cambió, la línea toma el nuevo unitario y su bruto (cantidad × unitario, 0 si
 * es gratis); el reducer vuelve a aplicar el descuento vigente sobre las bases nuevas. N16: una línea sin
 * dato fresco (error o null) conserva precio e impuesto y se reporta en `missing`.
 * Los extras no vienen en `productFoodsOne`: conservan su precio.
 * @param products líneas del carrito (también las de mesa u orden en espera).
 * @param fresh producto actualizado por pId (sin entrada o null = no se pudo consultar).
 * @returns líneas (mismo arreglo si nada cambió), cambios de precio y pIds sin refrescar.
 */
export const withFreshTaxFields = <T extends RefreshableLine>(
  products: readonly T[],
  fresh: ReadonlyMap<string, FreshProduct>
): { products: T[]; priceChanges: PriceChange[]; missing: string[] } => {
  let changed = false
  const priceChanges: PriceChange[] = []
  const missing: string[] = []
  const next = products.map(line => {
    const pId = String(line.pId)
    const product = fresh.get(pId)
    if (!product) {
      if (!missing.includes(pId)) missing.push(pId)
      return line
    }
    const fields = effectiveTaxFields(product)
    const unit = freshUnitPrice(product)
    const priceChanged = unit !== null && Number(line.unitPrice) !== unit
    const taxChanged = (line.effectiveTaxCode ?? null) !== fields.effectiveTaxCode || (line.effectiveTaxIncluded ?? null) !== fields.effectiveTaxIncluded ||
      (line.unclassifiedTax ?? false) !== fields.unclassifiedTax
    if (!priceChanged && !taxChanged) return line
    changed = true
    if (!priceChanged || unit === null) return { ...line, ...fields }
    const quantity = Number(line.ProQuantity ?? 1)
    priceChanges.push({ pId, pName: String(line.pName ?? product.pName ?? pId), from: Number(line.unitPrice), to: unit })
    return { ...line, ...fields, unitPrice: unit, ProPrice: line.free ? 0 : moneyNumber(productMinor(unit, quantity, 'reject', 'refresh.line')) }
  })
  return { products: changed ? next : (products as T[]), priceChanges, missing }
}

/**
 * Aviso tras el refresco: precios que cambiaron y productos que no se pudieron actualizar.
 * @param result salida de `withFreshTaxFields`.
 * @param result.priceChanges precios que cambiaron.
 * @param result.missing pIds sin refrescar.
 * @param names nombre por pId para los no refrescados.
 * @param money formateador de moneda.
 * @returns texto para el cajero.
 */
export const pricingRefreshMessage = (
  result: { priceChanges: readonly PriceChange[]; missing: readonly string[] },
  names: ReadonlyMap<string, string>,
  money: (value: number) => string = value => String(value)
): string => [
  PRICING_CHANGED_MESSAGE,
  ...result.priceChanges.map(change => `El precio de ${change.pName} cambió de ${money(change.from)} a ${money(change.to)}`),
  ...(result.missing.length ? [`No se pudo actualizar: ${result.missing.map(pId => names.get(pId) ?? pId).join(', ')}; conserva el precio anterior`] : [])
].join('. ')
