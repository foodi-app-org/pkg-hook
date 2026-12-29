import { formatMinor, minor, moneyNumber } from 'exact-cart-totals'

import type { SplitPart } from './split-payment'

export type PaymentAttempt = {
  reference: string; storeId: string; actorId: string; sessionId: string; payId: string
  kind: string; amountMinor: string; tenderedMinor: string | null; changeMinor: string | null; pendingOrderId?: string | null
  /** Efectivo físico cobrado si el cajero aceptó redondear: menor (a favor del cliente) o mayor (a favor del comercio) que amountMinor. Ausente = sin redondeo. */
  settlementMinor?: string | null
  /** PAY-5: referencia de autorización del datáfono o de la transferencia (opcional; solo si el cajero la escribe). */
  authorizationReference?: string | null
  /** Cobro con QR confirmado por el proveedor: no depende de cómo esté clasificado hoy el medio. */
  wallet?: boolean
  /** Otra parte de la venta, pagada con otro medio; `amountMinor` es solo lo del medio principal. */
  split?: SplitPart
}
/** PAY-5: medios en los que se ofrece la referencia de autorización (opcional: no toda transferencia la trae). */
export const AUTHORIZATION_REFERENCE_KINDS = ['CARD', 'BANK_TRANSFER']
export type PendingMarker = PaymentAttempt | { reference: string; legacy: true }
const ZERO = BigInt(0)
const present = <T>(value: T | null | undefined): value is T => value !== null && value !== undefined
/**
 * Valida y congela los datos de un intento de pago.
 * @param input Datos del pago.
 * @param input.reference Referencia de la venta.
 * @param input.storeId Comercio.
 * @param input.actorId Quien cobra.
 * @param input.sessionId Sesión de caja.
 * @param input.payId Medio de pago.
 * @param input.kind Clase de medio de pago.
 * @param input.total Total de la venta.
 * @param input.received Importe recibido.
 * @param input.change Cambio.
 * @param input.pendingOrderId Orden pendiente que se cobra.
 * @param input.payable Efectivo a cobrar tras el redondeo.
 * @param input.authorizationReference Referencia de autorización.
 * @returns Intento de pago.
 */
export function buildPaymentAttempt(input: {
  reference: string; storeId: string; actorId: string; sessionId: string; payId: string; kind: string
  total: unknown; received: unknown; change: unknown; pendingOrderId?: string | null
  /** Efectivo a cobrar tras un redondeo aceptado; omitir si no hay redondeo. */
  payable?: unknown
  /** Referencia de autorización (obligatoria en CARD/BANK_TRANSFER con importe). */
  authorizationReference?: string | null
}): PaymentAttempt {
  const { reference, storeId, actorId, sessionId, payId, kind } = input
  if (![reference, storeId, actorId, sessionId, payId].every(x => typeof x === 'string' && x.trim())) throw new Error('Contexto de pago incompleto')
  if (!['CASH','CARD','BANK_TRANSFER','DIGITAL_WALLET','OTHER'].includes(kind)) throw new Error('Clasifica el medio de pago')
  const total = minor(input.total)
  moneyNumber(total)
  const cash = kind === 'CASH'
  const payable = cash && present(input.payable) ? minor(input.payable) : total
  if (payable < ZERO || (payable === ZERO && total !== ZERO)) throw new Error('El redondeo de efectivo no puede dejar el cobro en cero')
  moneyNumber(payable)
  if (!cash && present(input.payable) && minor(input.payable) !== total) throw new Error('Solo el efectivo admite redondeo')
  const received = cash ? minor(total === ZERO && (input.received === null || input.received === undefined) ? 0 : input.received) : null
  const change = cash ? minor(input.change) : null
  if (cash) { moneyNumber(received!); moneyNumber(change!) }
  if (cash && (received! - change! !== payable || (total === ZERO && received !== ZERO))) throw new Error('Efectivo y vuelto no coinciden')
  if (!cash && minor(input.change ?? 0) !== ZERO) throw new Error('El pago no efectivo no admite vuelto')
  const authorization = typeof input.authorizationReference === 'string' ? input.authorizationReference.trim() : ''
  if (authorization.length > 100) throw new Error('La referencia de autorización es demasiado larga')
  return { reference, storeId, actorId, sessionId, payId, kind, amountMinor: total.toString(), tenderedMinor: received?.toString() ?? null, changeMinor: change?.toString() ?? null, pendingOrderId: input.pendingOrderId ?? null, ...(payable !== total ? { settlementMinor: payable.toString() } : {}), ...(authorization ? { authorizationReference: authorization } : {}) }
}
/**
 * Variables de pago para registrar la venta.
 * @param attempt Intento de pago.
 * @returns Variables de la mutación.
 */
export function paymentVariables(attempt: PaymentAttempt) {
  const main = {
    methodId: attempt.payId, amountApplied: formatMinor(BigInt(attempt.amountMinor)),
    cashTendered: attempt.tenderedMinor === null ? null : formatMinor(BigInt(attempt.tenderedMinor)),
    expectedChange: attempt.changeMinor === null ? null : formatMinor(BigInt(attempt.changeMinor)),
    idempotencyKey: `payment:${attempt.reference}`, confirmed: true,
    // Consentimiento del cajero: el backend aplica el sentido (DOWN/UP) solo a este pago.
    ...(present(attempt.settlementMinor) && attempt.settlementMinor !== attempt.amountMinor
      ? { cashRounding: BigInt(attempt.settlementMinor) > BigInt(attempt.amountMinor) ? 'UP' : 'DOWN' } : {}),
    ...(present(attempt.authorizationReference) ? { authorizationReference: attempt.authorizationReference } : {})
  }
  const { split } = attempt
  if (!split) return { cashSessionId: attempt.sessionId, paymentInput: main }
  const amount = formatMinor(BigInt(split.amountMinor))
  const cash = split.kind === 'CASH'
  return { cashSessionId: attempt.sessionId, paymentInputs: [main, {
    methodId: split.payId, amountApplied: amount, cashTendered: cash ? amount : null, expectedChange: cash ? '0.00' : null,
    idempotencyKey: `payment:${attempt.reference}:2`, confirmed: true
  }] }
}
/**
 * Lee el intento de pago guardado y descarta el que no corresponde.
 * @param raw Marcador guardado.
 * @param storeId Comercio activo.
 * @returns Marcador pendiente o `null`.
 */
export function readMarker(raw: string | null, storeId: string): PendingMarker | null {
  if (raw === null || raw === undefined) return null
  if (/^T-[A-Za-z0-9-]+$/.test(raw)) return { reference: raw, legacy: true }
  let m: PaymentAttempt
  try { m = JSON.parse(raw) } catch { throw new Error('Existe una referencia de cobro no legible. Requiere revisión administrativa.') }
  if (!m || m.storeId !== storeId || ![m.reference,m.actorId,m.sessionId,m.payId].every(v=>typeof v==='string'&&v.trim()) || !['CASH','CARD','BANK_TRANSFER','DIGITAL_WALLET','OTHER'].includes(m.kind)) throw new Error('Referencia de cobro inválida. Requiere revisión administrativa.')
  const validMinor=(v:unknown)=>typeof v==='string'&&/^\d{1,16}$/.test(v)
  // Formato antes de convertir: un importe corrupto debe fallar con este mensaje, no con un SyntaxError.
  if (!validMinor(m.amountMinor)) throw new Error('Importes pendientes no verificables')
  if (present(m.settlementMinor) && (m.kind !== 'CASH' || !validMinor(m.settlementMinor) || (BigInt(m.settlementMinor) === ZERO && BigInt(m.amountMinor) !== ZERO))) throw new Error('Importes pendientes no verificables')
  const physical = present(m.settlementMinor) ? m.settlementMinor : m.amountMinor
  if(!validMinor(m.amountMinor) || (m.kind==='CASH' ? !validMinor(m.tenderedMinor)||!validMinor(m.changeMinor)||BigInt(m.tenderedMinor!)-BigInt(m.changeMinor!)!==BigInt(physical) : m.tenderedMinor!==null||m.changeMinor!==null)) throw new Error('Importes pendientes no verificables')
  if (m.authorizationReference !== null && m.authorizationReference !== undefined && (typeof m.authorizationReference !== 'string' || m.authorizationReference.length > 100)) throw new Error('Referencia de autorización no verificable')
  if (m.pendingOrderId !== null && m.pendingOrderId !== undefined && (typeof m.pendingOrderId !== 'string' || m.pendingOrderId.length>200)) throw new Error('Orden pendiente no verificable')
  if (m.wallet !== undefined && typeof m.wallet !== 'boolean') throw new Error('Referencia de cobro inválida. Requiere revisión administrativa.')
  if (m.split !== undefined && (m.kind === 'CASH' || !m.split || typeof m.split.payId !== 'string' || !m.split.payId.trim() || m.split.payId === m.payId ||
    !['CASH','CARD','BANK_TRANSFER','DIGITAL_WALLET','OTHER'].includes(m.split.kind) || !validMinor(m.split.amountMinor) || BigInt(m.split.amountMinor) === ZERO)) throw new Error('Importes pendientes no verificables')
  for (const v of [m.amountMinor,m.tenderedMinor,m.changeMinor,m.settlementMinor ?? null]) if (v!==null) moneyNumber(BigInt(v))
  return m
}
/**
 * Lanza un error si el pago del servidor no coincide con el intento.
 * @param marker Intento pendiente.
 * @param rows Pagos devueltos por el servidor.
 */
export function assertPaymentEvidence(marker: PendingMarker, rows: unknown): void {
  const { split } = 'legacy' in marker ? { split: undefined } : marker
  if (!Array.isArray(rows) || rows.length !== (split ? 2 : 1)) throw new Error('No existe un único pago verificable para esta referencia. No registres otra venta.')
  const p = split && !('legacy' in marker) ? rows.find(row => row?.payId === marker.payId) : rows[0]
  if (!p || rows.some(row => row?.status !== 'CONFIRMED' || row.direction !== 'COLLECTION')) throw new Error('No existe un cobro confirmado')
  if ('legacy' in marker) throw new Error('El intento anterior no contiene datos suficientes para comprobar que es el mismo cobro. Consulta la venta y solicita revisión administrativa.')
  if (p.sessionId !== marker.sessionId || p.payId !== marker.payId || p.paymentKind !== marker.kind || p.amountAppliedMinor !== marker.amountMinor || p.settlementAmountMinor !== (marker.settlementMinor ?? marker.amountMinor) || p.roundingDeltaMinor !== (BigInt(marker.settlementMinor ?? marker.amountMinor) - BigInt(marker.amountMinor)).toString() || p.cashTenderedMinor !== marker.tenderedMinor || p.cashChangeMinor !== marker.changeMinor) throw new Error('La evidencia no coincide con el intento original. Requiere revisión administrativa.')
  const other = split ? rows.find(row => row !== p) : null
  if (split && (other?.sessionId !== marker.sessionId || other.payId !== split.payId || other.paymentKind !== split.kind || other.amountAppliedMinor !== split.amountMinor || other.settlementAmountMinor !== split.amountMinor)) throw new Error('La evidencia no coincide con el intento original. Requiere revisión administrativa.')
}
/**
 * Clasifica la respuesta al registrar una venta.
 * @param response Respuesta de la mutación.
 * @param reference Referencia enviada.
 * @param storeId Comercio esperado.
 * @returns Resultado confirmado, rechazado o desconocido.
 */
export function classifySaleResponse(response: any, reference: string, storeId?: string): 'CONFIRMED'|'REJECTED'|'UNKNOWN' {
  const sale = response?.data?.registerSalesStore
  if (sale?.success === true && sale.data?.pCodeRef === reference && (!storeId || sale.data?.idStore === storeId)) return 'CONFIRMED'
  if (sale?.success === false && !response?.errors?.length && !response?.error && !/referencia.*(existe|original)|verifica.*pago original|idempotenc/i.test(String(sale.message??''))) return 'REJECTED'
  return 'UNKNOWN'
}

type MarkerStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem' | 'key' | 'length'>
const walletPrefix = (storeId: string): string => `pos:pending-wallet-sale:${storeId}:`
/**
 * Una clave por cobro: dos pestañas del mismo operador no se pisan.
 * @param marker intento del cobro
 * @returns clave de su copia
 */
export const walletMarkerKey = (marker: PaymentAttempt): string => `${walletPrefix(marker.storeId)}${marker.actorId}:${marker.reference}`

/**
 * El cobro puede tener dinero en el proveedor sin venta registrada: hay que buscarlo allí antes de decir que no hubo.
 * Un marcador anterior no trae `wallet`; se reconoce por la clase del medio.
 * @param marker intento pendiente
 * @returns si pudo cobrarse con QR
 */
export const mayBeWallet = (marker: PendingMarker | null): marker is PaymentAttempt =>
  marker !== null && !('legacy' in marker) && (marker.wallet === true || marker.kind === 'DIGITAL_WALLET')

/**
 * Un cobro con QR sigue vivo aunque se cierre la aplicación, igual que el carrito: su referencia se guarda por
 * comercio y operador para no cobrar la misma venta dos veces al volver.
 * @param storage almacenamiento que sobrevive al cierre
 * @param marker intento del cobro
 */
export function keepWalletMarker(storage: MarkerStorage, marker: PaymentAttempt): void {
  storage.setItem(walletMarkerKey(marker), JSON.stringify(marker))
}

/**
 * @param storage almacenamiento que sobrevive al cierre
 * @param storeId comercio activo
 * @returns cobros con QR abiertos en este equipo; un dato ilegible se descarta porque el servidor conserva el cobro
 */
export function keptWalletMarkers(storage: MarkerStorage, storeId: string): PaymentAttempt[] {
  const keys = Array.from({ length: storage.length }, (_, index) => storage.key(index)).filter((key): key is string => key?.startsWith(walletPrefix(storeId)) === true)
  return keys.flatMap(key => {
    try {
      const marker = readMarker(storage.getItem(key), storeId)
      return mayBeWallet(marker) ? [marker] : []
    } catch {
      storage.removeItem(key)
      return []
    }
  })
}

/**
 * @param storage almacenamiento que sobrevive al cierre
 * @param storeId comercio activo
 * @param actorId operador actual
 * @param reference QR generado para el carrito en pantalla. Dos clientes pueden llevar lo mismo: los productos no identifican la venta
 * @returns el cobro que quedó abierto para ese carrito, o null
 */
export function keptWalletMarker(storage: MarkerStorage, storeId: string, actorId: string, reference: string): PaymentAttempt | null {
  return keptWalletMarkers(storage, storeId).find(marker => marker.actorId === actorId && marker.reference === reference) ?? null
}

/**
 * @param storage almacenamiento que sobrevive al cierre
 * @param marker intento que terminó; los demás no se tocan
 */
export function dropWalletMarker(storage: MarkerStorage, marker: PaymentAttempt): void {
  storage.removeItem(walletMarkerKey(marker))
}
