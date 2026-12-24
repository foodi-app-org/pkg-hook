
import { moneyCents, multiplyMoneyCents, percentMoneyCents } from './money-minor.utils'
import { hasPricingSources, fromMoneyCents, isCourtesyProduct, resolveBaseLineTotal, resolveExtraBaseTotal, restoreProductPricing, toMoneyCents } from './pricing.utils'

import type { LineTax } from 'exact-cart-totals'

export enum TypeDiscount { PERCENT = 'PERCENT', AMOUNT = 'AMOUNT' }
interface DiscountPayload { type: TypeDiscount; value: number }
type Notify = (notification: { title: string; backgroundColor: 'success' | 'error' | 'warning' | 'info'; description: string }) => void

/**
 * Allocate integer cents, preserving the total and stable order on ties.
 * @param bases
 * @param requested
 * @returns Centavos asignados a cada base.
 */
export function allocateCents(bases: number[], requested: number): number[] {
  const total = bases.reduce((s, n) => s + n, 0)
  if (!total || requested <= 0) return bases.map(() => 0)
  const target = Math.min(total, requested)
  // BigInt keeps proportional allocation exact even for large COP values.
  const divisor = BigInt(total)
  const numerators = bases.map(base => BigInt(base) * BigInt(target))
  const allocations = numerators.map(n => Number(n / divisor))
  let remainder = target - allocations.reduce((s, n) => s + n, 0)
  const order = numerators.map((n, i) => ({ i, rem: n % divisor })).sort((a, b) => a.rem === b.rem ? a.i - b.i : a.rem > b.rem ? -1 : 1)
  for (const { i } of order) {
    if (remainder === 0) break
    if (allocations[i] < bases[i]) { allocations[i]++; remainder-- }
  }
  return allocations
}

/** Impuesto efectivo por línea (mismo índice que PRODUCT), resuelto con withCartTaxes. */
export type CartLineTaxes = readonly (LineTax | null | undefined)[] | null | undefined

/**
 * Impuesto PER_UNIT incluido (bolsa): monto fijo dentro del precio que el descuento no puede reducir.
 * Misma regla que exact-cart-totals (cart-totals.ts `fixedTax`/`eligible`).
 * @param tax impuesto de la línea.
 * @param quantity cantidad de la línea.
 * @param free cortesía (no tiene base descontable).
 * @returns centavos no descontables; 0 si no aplica.
 */
export const includedFixedTaxCents = (tax: LineTax | null | undefined, quantity: unknown, free: boolean): number =>
  free || tax?.kind !== 'PER_UNIT' || !tax.included ? 0 : multiplyMoneyCents(tax.amountPerUnit, quantity) ?? 0

// Same discountable base used by the allocator and by the POS UI.
const buildDiscountLines = (state: { PRODUCT?: unknown } | null | undefined, lineTaxes?: CartLineTaxes) => {
  const products: any[] = Array.isArray(state?.PRODUCT) ? state.PRODUCT : []
  const lines = products.map((product, i) => {
    const free = isCourtesyProduct(product.free)
    const base = toMoneyCents(resolveBaseLineTotal(product))
    const extras: any[] = Array.isArray(product.dataExtra) ? product.dataExtra : []
    const prices = extras.map(ex => toMoneyCents(resolveExtraBaseTotal(ex)))
    const gross = base + prices.reduce((sum, p) => sum + p, 0)
    const discountable = free ? 0 : Math.max(0, gross - includedFixedTaxCents(lineTaxes?.[i], product.ProQuantity, free))
    return { product, free, base, extras, prices, discountable }
  })
  return lines
}

export const getDiscountableSubtotal = (state: { PRODUCT?: unknown } | null | undefined, lineTaxes?: CartLineTaxes): number => {
  if (!hasPricingSources(state?.PRODUCT)) return 0
  const gross = buildDiscountLines(state, lineTaxes).reduce((sum, line) => sum + line.discountable, 0)
  return Number.isSafeInteger(gross) && gross > 0 ? fromMoneyCents(gross) : 0
}

/** Preserve the existing global-discount scope: courtesy parents are excluded;
 * their selected extras are charged at full price, NOT gifted or discounted.
 * For paid parents, keep the original base-first, then extras allocation rule.
 * @param state
 * @param payload
 * @param sendNotification
 * @param lineTaxes impuesto por línea (DSC-3).
 * @returns Estado con el descuento aplicado.
 */
export const applyDiscountToCart = (state: any, payload: DiscountPayload, sendNotification?: Notify, lineTaxes?: CartLineTaxes) => {
  const type = String(payload?.type ?? TypeDiscount.PERCENT).toUpperCase()
  const value = Number(payload?.value)
  if (![TypeDiscount.PERCENT, TypeDiscount.AMOUNT].includes(type as TypeDiscount) || !Number.isFinite(value) || value < 0 || (type === TypeDiscount.PERCENT && value > 100)) {
    sendNotification?.({ title: 'Error', backgroundColor: 'warning', description: 'Descuento no válido.' })
    return state
  }
  if (!hasPricingSources(state?.PRODUCT)) {
    sendNotification?.({ title: 'Importes inválidos', backgroundColor: 'warning', description: 'No se puede recalcular sin precios originales válidos. Revisa los productos del carrito.' })
    return state
  }
  const lines = buildDiscountLines(state, lineTaxes)
  const gross = lines.reduce((sum, line) => sum + line.discountable, 0)
  if (!Number.isSafeInteger(gross)) {
    sendNotification?.({ title: 'Error', backgroundColor: 'error', description: 'El importe supera el rango seguro de cálculo.' })
    return state
  }
  const requested = type === TypeDiscount.PERCENT ? percentMoneyCents(gross, value) : moneyCents(value)
  if (requested === null) {
    sendNotification?.({ title: 'Importe inválido', backgroundColor: 'warning', description: 'El descuento supera el rango monetario permitido.' })
    return state
  }
  const applied = Math.min(gross, requested)
  const allocations = allocateCents(lines.map(line => line.discountable), applied)
  const breakdown: { pId: string | number; discountAmount: number }[] = []
  const nextProducts = lines.map((line, i) => {
    const allocated = allocations[i]
    const restored = restoreProductPricing(line.product)
    if (line.free || applied === 0) {
      breakdown.push({ pId: line.product.pId, discountAmount: 0 })
      // Explicitly strip old metadata even if a consumer has an outdated pricing helper.
      const { originalProPrice, discountAmount, discountPercent, ...clean } = restored
      const cleanExtras = Array.isArray(clean.dataExtra) ? clean.dataExtra.map((extra: any) => {
        const { originalNewExtraPrice, discountAmount, discountPercent, ...rest } = extra
        return rest
      }) : undefined
      return { ...clean, ...(cleanExtras === undefined ? {} : { dataExtra: cleanExtras }), ...(line.free ? { free: true, ProPrice: 0, discountAmount: 0, discountPercent: 0 } : {}) }
    }
    const onBase = Math.min(line.base, allocated)
    const extraAlloc = allocateCents(line.prices, allocated - onBase)
    const extras = line.extras.map((ex, j) => ({
      ...restored.dataExtra[j],
      originalNewExtraPrice: fromMoneyCents(line.prices[j]),
      newExtraPrice: fromMoneyCents(line.prices[j] - extraAlloc[j]),
      // Product-level discountAmount still contains base + extras, per legacy API.
      // The extra price itself is authoritative; avoid new GraphQL input fields.
    }))
    breakdown.push({ pId: line.product.pId, discountAmount: fromMoneyCents(allocated) })
    return {
      ...restored,
      originalProPrice: fromMoneyCents(line.base),
      ProPrice: fromMoneyCents(line.base - onBase),
      ...(Array.isArray(line.product.dataExtra) ? { dataExtra: extras } : {}),
      discountAmount: fromMoneyCents(allocated),
      discountPercent: line.discountable > 0 ? Math.round(allocated / line.discountable * 1_000_000) / 10_000 : 0
    }
  })
  if (applied > 0) {
    sendNotification?.({ title: 'Descuento aplicado', backgroundColor: 'success', description: 'Se actualizó el total de la venta.' })
  } else if (value > 0) {
    sendNotification?.({ title: 'Descuento no aplicado', backgroundColor: 'warning', description: gross === 0 ? 'No hay productos con importe descontable.' : 'El descuento equivale a cero con la precisión monetaria actual.' })
  } else {
    sendNotification?.({ title: 'Descuento eliminado', backgroundColor: 'info', description: 'Se restauraron los precios de venta.' })
  }
  return { ...state, PRODUCT: nextProducts, discountType: applied > 0 ? type : TypeDiscount.PERCENT, discountPercent: applied > 0 && type === TypeDiscount.PERCENT ? value : 0, discountAmount: fromMoneyCents(applied), discountBreakdown: applied ? breakdown : [] }
}

/** Repairs old cart / pending-order data only for courtesy lines when no discount is active. * @param lineTaxes impuesto por línea (DSC-3).
 * @param state
 * @param lineTaxes
 * @returns Estado con el descuento recalculado.
 */
export const reapplyActiveDiscount = (state: any, lineTaxes?: CartLineTaxes): any => {
  if (!hasPricingSources(state?.PRODUCT)) return state
  const type = state?.discountType === TypeDiscount.AMOUNT ? TypeDiscount.AMOUNT : TypeDiscount.PERCENT
  const value = Number(type === TypeDiscount.AMOUNT ? state?.discountAmount : state?.discountPercent)
  if (Number.isFinite(value) && value > 0) return applyDiscountToCart(state, { type, value }, undefined, lineTaxes)
  let changed = false
  const products = Array.isArray(state?.PRODUCT) ? state.PRODUCT.map((p: any) => {
    if (!isCourtesyProduct(p.free)) return p
    const restored = restoreProductPricing(p)
    if (p.ProPrice !== 0 || Number(p.discountAmount ?? 0) !== 0 || Number(p.discountPercent ?? 0) !== 0 || (p.originalProPrice !== null && p.originalProPrice !== undefined) || (Array.isArray(p.dataExtra) && p.dataExtra.some((ex: any, i: number) => ex.newExtraPrice !== restored.dataExtra[i].newExtraPrice || (ex.originalNewExtraPrice !== null && ex.originalNewExtraPrice !== undefined)))) { changed = true; return restored }
    return p
  }) : []
  return changed ? { ...state, PRODUCT: products } : state
}

/** Clear stale discount metadata when the last eligible line disappears.
 * Do not clear a valid 100% discount: its pre-discount base is still positive.
 * All other cart changes retain their existing pricing behavior.
 * @param state
 * @param lineTaxes impuesto por línea (DSC-3).
 * @returns Estado sin datos de descuento obsoletos.
 */
export const reconcileUnavailableDiscount = <T extends { PRODUCT?: unknown; discountPercent?: number; discountAmount?: number }>(state: T, lineTaxes?: CartLineTaxes): T => {
  const percent = Number(state.discountPercent ?? 0)
  const amount = Number(state.discountAmount ?? 0)
  if (percent <= 0 && amount <= 0) return state
  if (getDiscountableSubtotal(state, lineTaxes) > 0 && amount > 0) return state
  return applyDiscountToCart(state, { type: TypeDiscount.PERCENT, value: 0 }, undefined, lineTaxes) as T
}
