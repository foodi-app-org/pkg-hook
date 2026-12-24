import { minor, moneyNumber, formatMinor } from 'exact-cart-totals'

import { moneyCents } from './money-minor.utils'

export type CashReceivedMode = 'manual' | 'exact'
export type CashPaymentKind = 'cash' | 'non-cash' | 'unknown'

export interface CashCheckoutInfo {
  kind: CashPaymentKind
  receivedMode: CashReceivedMode
  receivedText: string
  subtotal: number
  delivery: number
  /** Propina voluntaria (Ley 1935): fuera de la base, suma al total a cobrar. */
  tip: number
  total: number
  received: number | null
  /** Efectivo físico a cobrar: igual a total salvo redondeo aceptado por el cajero. */
  payable: number
  /** payable − total: negativo a favor del cliente, positivo a favor del comercio. La venta no cambia; es redondeo de efectivo. */
  rounding: number
  change: number
  missing: number
  canSubmit: boolean
  message: string
  hasItems: boolean
  amountsValid: boolean
}

const MONEY_SCALE = 100
export const TIP_ABOVE_SALE = 'La propina no puede superar el valor de la venta.'
// Preserve the previous business limit on change, independently of GraphQL Float.
const MAX_CHANGE_CENTS = 2147483647 * MONEY_SCALE
const LOCAL_MONEY = /^(?:\d+|\d{1,3}(?:\.\d{3})+)(?:,\d+)?$/
const CASH_MONEY = /^(?:\d+|\d{1,3}(?:\.\d{3})+)(?:,\d{1,2})?$/


/**
 * Convierte un importe en COP a centavos.
 * @param value Valor ingresado.
 * @param emptyAsZero Trata el vacío como cero.
 * @param strict Aplica el formato estricto del recibido.
 * @returns Centavos o `null` si no es válido.
 */
function parseCopCents(value: unknown, emptyAsZero = false, strict = false): number | null {
  if ((value === null || value === undefined) || (typeof value === 'string' && value.trim() === '')) {
    return emptyAsZero ? 0 : null
  }
  let number: number
  if (typeof value === 'number') number = value
  else if (typeof value === 'string') {
    const raw = value.trim()
    if (!LOCAL_MONEY.test(raw)) return null
    number = Number(raw.replace(/\./g, '').replace(',', '.'))
  } else return null
  if (!Number.isFinite(number) || number < 0) return null
  const normalized = typeof value === 'string' ? value.trim().replace(/\./g, '').replace(',', '.') : number
  if (!strict) return moneyCents(normalized)
  try { const units = minor(normalized); moneyNumber(units); return Number(units) } catch { return null }
}

/**
 * Public API continues to return COP (not cents).
 * @param value Valor ingresado.
 * @param emptyAsZero Trata el vacío como cero.
 * @returns Importe en COP o `null` si no es válido.
 */
export function parseCop(value: unknown, emptyAsZero = false): number | null {
  const cents = parseCopCents(value, emptyAsZero)
  return cents === null ? null : cents / MONEY_SCALE
}

/**
 * Convierte el efectivo recibido a centavos.
 * @param raw Texto ingresado.
 * @returns Centavos o `null` si no es válido.
 */
function parseCashReceivedCents(raw: string): number | null {
  if (typeof raw !== 'string' || !CASH_MONEY.test(raw.trim())) return null
  return parseCopCents(raw, false, true)
}

/**
 * Convierte el efectivo recibido a COP.
 * @param raw Texto ingresado.
 * @returns Importe en COP o `null` si no es válido.
 */
export function parseCashReceived(raw: string): number | null {
  const cents = parseCashReceivedCents(raw)
  return cents === null ? null : cents / MONEY_SCALE
}

/**
 * Calcula total, cambio y faltante del cobro.
 * @param input Datos del cobro.
 * @param input.kind Clase de medio de pago.
 * @param input.subtotal Subtotal.
 * @param input.delivery Domicilio.
 * @param input.tip Propina voluntaria.
 * @param input.receivedText Importe recibido, como se escribió.
 * @param input.hasItems Hay productos en el carrito.
 * @param input.receivedMode Modo de captura del recibido.
 * @param input.integrityMessage Problema de integridad del carrito.
 * @param input.blockingMessage Motivo que bloquea el cobro.
 * @param input.payableMinor Efectivo a cobrar tras el redondeo, en unidades menores.
 * @returns Estado del cobro.
 */
export function calculateCashCheckout(input: {
  kind: CashPaymentKind
  subtotal: unknown
  delivery: unknown
  /** Propina voluntaria; vacía = 0. */
  tip?: unknown
  receivedText: string
  hasItems: boolean
  receivedMode?: CashReceivedMode
  integrityMessage?: string
  blockingMessage?: string
  /** Efectivo a cobrar tras un redondeo aceptado (unidades menores): menor o mayor que el total, nunca cero. */
  payableMinor?: bigint | null
}): CashCheckoutInfo {
  const subtotal = parseCopCents(input.subtotal, false, true)
  const delivery = parseCopCents(input.delivery, true, true)
  const tip = parseCopCents(input.tip, true, true)
  const cash = input.kind === 'cash'
  let totalCents: number | null = null
  if (subtotal !== null && delivery !== null && tip !== null) {
    try { const units = BigInt(subtotal) + BigInt(delivery) + BigInt(tip); moneyNumber(units); totalCents = Number(units) } catch { /* fail closed */ }
  }
  const total = totalCents ?? 0
  const amountsValid = totalCents !== null && !input.integrityMessage
  const showCash = cash && input.hasItems && amountsValid && total > 0
  // Redondeo aceptado: solo efectivo, en cualquier sentido y nunca a $0 (sería regalar la venta).
  let rounded = showCash && typeof input.payableMinor === 'bigint' && input.payableMinor > BigInt(0) && input.payableMinor !== BigInt(total)
  // Un cobro redondeado fuera del rango exacto no se aplica (falla cerrado: se cobra el total).
  if (rounded) { try { moneyNumber(input.payableMinor as bigint) } catch { rounded = false } }
  const payable = rounded ? Number(input.payableMinor) : total
  const receivedMode = cash && input.receivedMode === 'exact' ? 'exact' : 'manual'
  const receivedText = showCash && receivedMode === 'exact' ? formatMinor(BigInt(payable)).replace('.', ',') : input.receivedText
  const received = showCash ? parseCashReceivedCents(receivedText) : null
  const result: CashCheckoutInfo = {
    kind: input.kind,
    receivedMode,
    receivedText: showCash ? receivedText : '',
    subtotal: input.hasItems ? moneyNumber(BigInt(subtotal ?? 0)) : 0,
    delivery: input.hasItems ? moneyNumber(BigInt(delivery ?? 0)) : 0,
    tip: input.hasItems ? moneyNumber(BigInt(tip ?? 0)) : 0,
    total: input.hasItems && amountsValid ? moneyNumber(BigInt(total)) : 0,
    received: showCash && received !== null ? moneyNumber(BigInt(received)) : null,
    payable: input.hasItems && amountsValid ? moneyNumber(BigInt(payable)) : 0,
    rounding: rounded ? (payable < total ? -moneyNumber(BigInt(total - payable)) : moneyNumber(BigInt(payable - total))) : 0,
    change: 0,
    missing: 0,
    canSubmit: false,
    message: '',
    hasItems: input.hasItems,
    amountsValid
  }
  if (!input.hasItems) result.message = 'Agrega al menos un producto.'
  else if (!amountsValid) result.message = input.integrityMessage || 'Verifica el total, el domicilio y la propina (máximo dos decimales).'
  else if (input.kind === 'unknown') result.message = 'Selecciona un método de pago válido.'
  else if (!cash || total === 0) result.canSubmit = true
  else if (received === null) {result.message = receivedText.trim()
    ? 'Ingresa un monto válido con máximo dos decimales.'
    : 'Ingresa el efectivo recibido.'}
  else if (received < payable) {
    try { result.missing = moneyNumber(BigInt(payable - received)); result.message = 'El efectivo recibido es insuficiente.' } catch { result.message = 'Importe fuera del rango exacto permitido.' }
  } else if (received - payable > MAX_CHANGE_CENTS) {
    result.message = 'El vuelto supera el límite permitido.'
  } else {
    try { result.change = moneyNumber(BigInt(received - payable)); result.canSubmit = true } catch { result.message = 'El vuelto no se puede representar exactamente.' }
  }
  if (input.blockingMessage && input.hasItems && amountsValid) {
    result.canSubmit = false
    result.message = input.blockingMessage
  } else if (input.hasItems && amountsValid && (tip ?? 0) > (subtotal ?? 0)) {
    // Mismo tope que el back (propina ≤ neto de la venta).
    result.canSubmit = false
    result.message = TIP_ABOVE_SALE
  }
  return result
}
