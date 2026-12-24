import { multiplyMoney, normalizeProductId } from './handleChangeNumber.utils'
import { recalculateCounter } from './recalculateCounter.utils'

import type { SalesState } from '../types'
import type { Product } from 'typesdefs'

/** Unit the server rejected: a cart line (`PRODUCT`) or an extra inside a line (`EXTRA`, pId = exPid). */
export type StockShortfallUnitType = 'PRODUCT' | 'EXTRA'

/** A sale rejected because a cart line exceeds what can still be sold (server `stock.insufficient`). */
export interface StockShortfall {
  pId: string
  unitType: StockShortfallUnitType
  /** Real name of the unit from the server (null on older servers). */
  name: string | null
  requested: number
  /** Sellable now = existencias − reservadas (never negative here). */
  available: number
  reserved: number
  onHand: number | null
  message: string
}

export interface SaleErrorLike {
  message?: string | null
  type?: string | null
  context?: { pId?: string | null, unitType?: string | null, name?: string | null, value?: number | null, limit?: number | null, reserved?: number | null, onHand?: number | null } | null
}

const count = (value: unknown): number | null => {
  const number = Number(value)
  return value === null || value === undefined || !Number.isFinite(number) ? null : Math.trunc(number)
}

/**
 * First stock shortfall of a failed sale, with the breakdown the POS shows and the line to fix.
 * @param errors - `registerSalesStore.errors`.
 * @returns Shortfall, or null when the failure is not a stock one (or lacks the unit).
 */
export const stockShortfallOf = (errors: readonly SaleErrorLike[] | null | undefined): StockShortfall | null => {
  const error = (errors ?? []).find(item => item?.type === 'stock.insufficient' && typeof item.context?.pId === 'string' && item.context.pId !== '')
  if (!error?.context?.pId) return null
  return {
    pId: error.context.pId,
    unitType: error.context.unitType === 'EXTRA' ? 'EXTRA' : 'PRODUCT',
    name: typeof error.context.name === 'string' && error.context.name.trim() !== '' ? error.context.name : null,
    requested: count(error.context.value) ?? 0,
    available: Math.max(0, count(error.context.limit) ?? 0),
    reserved: Math.max(0, count(error.context.reserved) ?? 0),
    onHand: count(error.context.onHand),
    message: error.message ?? 'Stock insuficiente'
  }
}

/**
 * "Existencias 6 · Reservadas 4 · Disponibles 2" (existencias omitted when unknown).
 * @param shortfall Faltante de existencias.
 * @returns Desglose legible.
 */
export const shortfallBreakdown = (shortfall: Pick<StockShortfall, 'onHand' | 'reserved' | 'available'>): string =>
  [shortfall.onHand !== null ? `Existencias ${shortfall.onHand}` : null, `Reservadas ${shortfall.reserved}`, `Disponibles ${shortfall.available}`]
    .filter(Boolean).join(' · ')

/**
 * Sets the quantity of the cart line `pId` (0 or less removes it), repricing from the line's own
 * unit price — independent of the catalog page (`productsFood`).
 * @param state - Sales state.
 * @param pId - Cart line product id.
 * @param quantity - Target quantity.
 * @returns New state, or the same `state` when the line is absent or already at `quantity`.
 */
export const adjustLineQuantity = (state: SalesState, pId: string, quantity: number): SalesState => {
  const id = normalizeProductId(pId)
  const lines: Product[] = Array.isArray(state?.PRODUCT) ? state.PRODUCT : []
  const index = id ? lines.findIndex(line => normalizeProductId(line?.pId) === id) : -1
  if (index === -1 || !Number.isFinite(quantity)) return state
  const target = Math.max(0, Math.trunc(quantity))
  const line = lines[index]
  if (target > 0 && Number(line.ProQuantity) === target) return state
  const PRODUCT = target <= 0
    ? lines.filter((_, i) => i !== index)
    : lines.map((item, i) => {
      if (i !== index) return item
      const current = Number(item.ProQuantity)
      const unitPrice = Number.isFinite(Number(item.unitPrice)) && Number(item.unitPrice) >= 0
        ? Number(item.unitPrice)
        : (Number.isFinite(current) && current > 0 ? (Number(item.ProPrice) || 0) / current : 0)
      return { ...item, ProQuantity: target, ProPrice: item.free ? 0 : multiplyMoney(unitPrice, target) }
    })
  return { ...state, PRODUCT, counter: recalculateCounter(PRODUCT) }
}

/**
 * "Ajustar": applies a stock shortfall to the real cart. Extras are never auto-adjusted (the line
 * is a product; the user reviews its complementos).
 * @param state - Sales state.
 * @param shortfall - Current shortfall.
 * @returns New state, or the same `state` when nothing could be corrected.
 */
export const applyStockShortfall = (state: SalesState, shortfall: StockShortfall | null): SalesState =>
  shortfall === null || shortfall.unitType !== 'PRODUCT' ? state : adjustLineQuantity(state, shortfall.pId, shortfall.available)

/** What "Ajustar" must do: the line action to dispatch (if any) and whether the alert closes. */
export interface StockShortfallAdjustPlan {
  action: { pId: string, quantity: number } | null
  close: boolean
}

/**
 * Plans "Ajustar": nothing while the cart is locked (a charge in flight drops cart actions) or when
 * the cart would not change (extra, line gone); otherwise adjust the line and close the alert.
 * @param state - Sales state.
 * @param shortfall - Current shortfall.
 * @param locked - Cart actions are being discarded (sale submission / cash storage not ready).
 * @returns Plan.
 */
export const planStockShortfallAdjust = (state: SalesState, shortfall: StockShortfall | null, locked: boolean): StockShortfallAdjustPlan =>
  shortfall === null || locked || applyStockShortfall(state, shortfall) === state
    ? { action: null, close: false }
    : { action: { pId: shortfall.pId, quantity: shortfall.available }, close: true }
