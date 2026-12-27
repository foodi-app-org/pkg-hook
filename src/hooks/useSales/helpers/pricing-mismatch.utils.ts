import { moneyNumber, productMinor } from 'exact-cart-totals'

import { effectiveTaxFields } from './line-tax.utils'
import { freshMeasureUnit } from './measure-unit.utils'
import { withOwnReservation } from './own-reservation.utils'
import { sellableStock } from './sellable-stock.utils'

export const PRICING_CHANGED_MESSAGE = 'Los impuestos o precios cambiaron; revisa el total y vuelve a cobrar'

/**
 * H7: el back rechazó la venta porque el total del POS no cuadra con el que recalcula
 * (`pricing.mismatch`: catálogo, impuesto efectivo o domicilio cambiaron desde que se cargaron).
 * @param errors `errors[]` de `registerSalesStore`.
 * @returns true si hay que refrescar catálogo e impuestos antes de reintentar.
 */
export const isPricingMismatch = (errors: ReadonlyArray<{ type?: string | null } | null> | null | undefined): boolean =>
  Array.isArray(errors) && errors.some(error => error?.type === 'pricing.mismatch')

export type FreshProduct = StockFields & { ProPrice?: unknown; measureUnit?: string | null; pName?: string | null; taxPreview?: { code?: string | null; included?: boolean | null; source?: string | null } | null } | null | undefined

/** Existencias de un producto, del catálogo o del evento de disponibilidad. */
export interface StockFields { manageStock?: unknown; stock?: unknown; availableStock?: unknown }

/**
 * Control de inventario y límite vigentes para una línea. `stock` guarda lo vendible, como al agregarla:
 * incluye lo apartado por la orden retomada, y en una línea de mesa es lo físico.
 * @param line línea del carrito.
 * @param product existencias frescas (sin ellas la línea no cambia).
 * @param credit unidades apartadas por la orden retomada, por pId.
 * @returns la misma línea si nada cambió.
 */
const withStock = <T extends RefreshableLine>(line: T, product: StockFields, credit: Readonly<Record<string, number>>): T => {
  const hasStock = Number.isFinite(Number(product.stock ?? NaN))
  const manageStock = typeof product.manageStock === 'boolean' ? product.manageStock : line.manageStock
  const stock = !hasStock
    ? line.stock
    : sellableStock(line.fromTableSession === true ? { stock: product.stock } : withOwnReservation({ pId: line.pId, stock: product.stock, availableStock: product.availableStock }, credit))
  return manageStock === line.manageStock && stock === line.stock ? line : { ...line, manageStock, stock }
}

/**
 * Lleva a las líneas las existencias que llegaron por el evento de disponibilidad: una línea fuera de la
 * página visible del catálogo no tiene otra fuente. No toca precio ni cantidad.
 * @param products líneas del carrito.
 * @param fresh existencias por pId.
 * @param credit unidades apartadas por la orden retomada, por pId.
 * @returns líneas (mismo arreglo si nada cambió).
 */
export const withFreshStock = <T extends RefreshableLine>(products: readonly T[], fresh: ReadonlyMap<string, StockFields>, credit: Readonly<Record<string, number>> = {}): T[] => {
  const next = products.map(line => {
    const product = fresh.get(String(line.pId))
    return product ? withStock(line, product, credit) : line
  })
  return next.some((line, index) => line !== products[index]) ? next : (products as T[])
}

export interface PriceChange { pId: string; pName: string; from: number; to: number }

type RefreshableLine = {
  pId?: unknown
  manageStock?: unknown
  stock?: unknown
  fromTableSession?: unknown
  pName?: string | null
  unitPrice?: unknown
  ProPrice?: unknown
  ProQuantity?: unknown
  free?: boolean
  measureUnit?: string | null
  effectiveTaxCode?: string | null
  effectiveTaxIncluded?: boolean | null
  unclassifiedTax?: boolean
}

/**
 * La misma línea si la unidad de medida no cambió.
 * @param line Línea del carrito.
 * @param product Producto recién consultado.
 * @returns {T} La línea con la unidad vigente.
 */
const withUnit = <T extends RefreshableLine>(line: T, product: FreshProduct): T => {
  const fresh = freshMeasureUnit(product)
  return 'measureUnit' in fresh && (fresh.measureUnit ?? null) !== (line.measureUnit ?? null) ? { ...line, ...fresh } : line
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
 * @param credit unidades apartadas por la orden retomada, por pId.
 * @returns líneas (mismo arreglo si nada cambió), cambios de precio y pIds sin refrescar.
 */
export const withFreshTaxFields = <T extends RefreshableLine>(
  products: readonly T[],
  fresh: ReadonlyMap<string, FreshProduct>,
  credit: Readonly<Record<string, number>> = {}
): { products: T[]; priceChanges: PriceChange[]; missing: string[] } => {
  let changed = false
  const priceChanges: PriceChange[] = []
  const missing: string[] = []
  const next = products.map(current => {
    const pId = String(current.pId)
    const product = fresh.get(pId)
    if (!product) {
      if (!missing.includes(pId)) missing.push(pId)
      return current
    }
    const line = withUnit(withStock(current, product, credit), product)
    if (line !== current) changed = true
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
