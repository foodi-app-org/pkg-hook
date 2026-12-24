import { cashRounding, formatMinor, minor } from 'exact-cart-totals'

import type { CashSession, FinancialKind } from './types'

type RoundingSession = Pick<CashSession, 'roundingUnitMinor' | 'roundingRule'>

/**
 * Pesos legibles desde unidades menores ("879800" → "$8.798").
 * @param value Importe en unidades menores.
 * @returns Importe formateado.
 */
const pesos = (value: bigint): string => {
  const [units, cents] = formatMinor(value).split('.')
  const grouped = units.replace(/\B(?=(\d{3})+(?!\d))/g, '.')
  return `$${cents === '00' ? grouped : `${grouped},${cents}`}`
}

/** Sentido del redondeo de efectivo: DOWN a favor del cliente, UP a favor del comercio. */
export type CashRoundingDirection = 'DOWN' | 'UP'

/** Quién se beneficia de cada sentido (texto único para caja, configuración y comprobantes). */
export const CASH_ROUNDING_BENEFICIARY: Record<CashRoundingDirection, string> = {
  DOWN: 'a favor del cliente',
  UP: 'a favor del comercio'
}

/**
 * Normaliza el sentido configurado en el comercio (StoreSettings.cashRoundingDirection).
 * @param value Valor guardado.
 * @returns 'UP' solo si se configuró así; cualquier otro valor es 'DOWN' (comportamiento histórico).
 */
export const cashRoundingDirectionOf = (value: unknown): CashRoundingDirection => value === 'UP' ? 'UP' : 'DOWN'

/** Un sentido posible del redondeo para el total actual. */
export interface CashRoundingOption {
  direction: CashRoundingDirection
  /** Efectivo a cobrar si se acepta (múltiplo de la moneda mínima). */
  payableMinor: bigint
  /** payable − total: negativo lo absorbe el comercio, positivo lo paga el cliente. */
  roundingMinor: bigint
}

/** Oferta de redondeo que el cajero puede aceptar para cobrar en efectivo. */
export interface CashRoundingOffer {
  /** Total de la venta (no cambia). */
  totalMinor: bigint
  /** Sentido propuesto: el del comercio, o UP si redondear hacia abajo dejaría el cobro en $0. */
  direction: CashRoundingDirection
  /** Efectivo a cobrar si acepta el sentido propuesto. */
  payableMinor: bigint
  /** payable − total del sentido propuesto. */
  roundingMinor: bigint
  unitMinor: bigint
  /** Sentidos que el cajero puede elegir en esta venta; DOWN es null si daría $0. */
  options: { DOWN: CashRoundingOption | null, UP: CashRoundingOption }
  /** Explicación para el cajero (no depende del sentido elegido). */
  message: string
}

/**
 * Si el total no se puede pagar exacto en efectivo, describe los redondeos que el
 * cajero puede aceptar: hacia abajo (a favor del cliente) o hacia arriba (a favor
 * del comercio). null si no aplica (otro medio, total representable, sin caja o
 * política incompatible).
 * @param session Política de efectivo de la caja abierta.
 * @param kind Clase financiera del medio de pago.
 * @param total Total de la venta.
 * @param preferred Sentido configurado en el comercio; se propone primero.
 * @returns Oferta de redondeo o null.
 */
export function cashRoundingOffer (session: RoundingSession | null, kind: FinancialKind | undefined, total: unknown, preferred: CashRoundingDirection = 'DOWN'): CashRoundingOffer | null {
  if (kind !== 'CASH' || !session || session.roundingRule !== 'REJECT') return null
  try {
    const unit = BigInt(session.roundingUnitMinor)
    if (unit <= BigInt(0)) return null
    const r = cashRounding(minor(total), unit)
    if (r.representable) return null
    // Hacia abajo nunca puede dejar el cobro en $0 (sería regalar la venta): solo queda hacia arriba.
    const down: CashRoundingOption | null = r.lowerMinor > BigInt(0)
      ? { direction: 'DOWN', payableMinor: r.lowerMinor, roundingMinor: r.lowerMinor - r.totalMinor } : null
    const up: CashRoundingOption = { direction: 'UP', payableMinor: r.upperMinor, roundingMinor: r.upperMinor - r.totalMinor }
    const proposed = preferred === 'DOWN' && down ? down : up
    const choices = [
      ...(down ? [`${pesos(down.payableMinor)} (${CASH_ROUNDING_BENEFICIARY.DOWN})`] : []),
      `${pesos(up.payableMinor)} (${CASH_ROUNDING_BENEFICIARY.UP})`
    ].join(' o a ')
    return {
      totalMinor: r.totalMinor,
      direction: proposed.direction,
      payableMinor: proposed.payableMinor,
      roundingMinor: proposed.roundingMinor,
      unitMinor: unit,
      options: { DOWN: down, UP: up },
      message: `El total ${pesos(r.totalMinor)} no se puede pagar exacto en efectivo (la moneda mínima es ${pesos(unit)}). Cobra con otro medio, ajusta el precio o redondea a ${choices}.`
    }
  } catch {
    return null
  }
}

/**
 * Opción de la oferta para el sentido pedido; si no existe (hacia abajo daría $0), la propuesta.
 * @param offer Oferta vigente.
 * @param direction Sentido elegido por el cajero, o null si aún no eligió.
 * @returns Opción a cobrar.
 */
export const cashRoundingChoice = (offer: CashRoundingOffer, direction: CashRoundingDirection | null): CashRoundingOption =>
  (direction ? offer.options[direction] : null) ?? offer.options[offer.direction] ?? offer.options.UP

/**
 * Valida que el cobro físico sea posible con la política de efectivo de la caja.
 * @param session Política de efectivo de la caja abierta.
 * @param kind Clase financiera del medio de pago.
 * @param total Total de la venta.
 * @param received Efectivo recibido.
 * @param rounded true si el cajero aceptó redondear (en cualquier sentido) en esta venta.
 * @returns Mensaje de bloqueo o '' si se puede cobrar.
 */
export function verifyPhysicalCheckout (session: RoundingSession | null, kind: FinancialKind | undefined, total: unknown, received: unknown, rounded = false): string {
  if (!kind || kind === 'UNKNOWN') return 'Clasifica el medio de pago en Finanzas.'
  if (kind !== 'CASH') return ''
  if (!session) return 'Abre la caja antes de cobrar.'
  try {
    const unit = BigInt(session.roundingUnitMinor)
    if (session.roundingRule !== 'REJECT' || unit <= BigInt(0)) return 'Política de efectivo incompatible. Revisa configuración.'
    const offer = cashRoundingOffer(session, kind, total)
    if (offer && !rounded) return offer.message
    if (received !== null && received !== undefined && minor(received) % unit !== BigInt(0)) return 'El efectivo recibido no coincide con las denominaciones disponibles.'
  } catch {
    return 'Importe de cobro inválido.'
  }
  return ''
}

export const canonicalMoney = (x: unknown): string => formatMinor(minor(x))
