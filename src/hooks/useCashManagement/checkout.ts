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

/** Oferta de redondeo que el cajero puede aceptar para cobrar en efectivo. */
export interface CashRoundingOffer {
  /** Total de la venta (no cambia). */
  totalMinor: bigint
  /** Efectivo a cobrar si acepta (múltiplo inferior de la moneda mínima). */
  payableMinor: bigint
  /** payable − total (negativo): lo que absorbe el comercio. */
  roundingMinor: bigint
  unitMinor: bigint
  /** Explicación para el cajero. */
  message: string
}

/**
 * Si el total no se puede pagar exacto en efectivo, describe el redondeo hacia
 * abajo que el cajero puede aceptar. null si no aplica (otro medio, total
 * representable, sin caja o política incompatible).
 * @param session Política de efectivo de la caja abierta.
 * @param kind Clase financiera del medio de pago.
 * @param total Total de la venta.
 * @returns Oferta de redondeo o null.
 */
export function cashRoundingOffer (session: RoundingSession | null, kind: FinancialKind | undefined, total: unknown): CashRoundingOffer | null {
  if (kind !== 'CASH' || !session || session.roundingRule !== 'REJECT') return null
  try {
    const unit = BigInt(session.roundingUnitMinor)
    if (unit <= BigInt(0)) return null
    const r = cashRounding(minor(total), unit)
    // Sin oferta si el total es exacto o menor que la moneda mínima (redondear daría $0).
    if (r.representable || r.payableMinor === BigInt(0)) return null
    return {
      totalMinor: r.totalMinor,
      payableMinor: r.payableMinor,
      roundingMinor: r.roundingMinor,
      unitMinor: unit,
      message: `El total ${pesos(r.totalMinor)} no se puede pagar exacto en efectivo (la moneda mínima es ${pesos(unit)}; admite ${pesos(r.lowerMinor)} o ${pesos(r.upperMinor)}). Cobra con otro medio, ajusta el precio o redondea a ${pesos(r.payableMinor)}.`
    }
  } catch {
    return null
  }
}

/**
 * Valida que el cobro físico sea posible con la política de efectivo de la caja.
 * @param session Política de efectivo de la caja abierta.
 * @param kind Clase financiera del medio de pago.
 * @param total Total de la venta.
 * @param received Efectivo recibido.
 * @param roundDown true si el cajero aceptó redondear hacia abajo en esta venta.
 * @returns Mensaje de bloqueo o '' si se puede cobrar.
 */
export function verifyPhysicalCheckout (session: RoundingSession | null, kind: FinancialKind | undefined, total: unknown, received: unknown, roundDown = false): string {
  if (!kind || kind === 'UNKNOWN') return 'Clasifica el medio de pago en Finanzas.'
  if (kind !== 'CASH') return ''
  if (!session) return 'Abre la caja antes de cobrar.'
  try {
    const unit = BigInt(session.roundingUnitMinor)
    if (session.roundingRule !== 'REJECT' || unit <= BigInt(0)) return 'Política de efectivo incompatible. Revisa configuración.'
    const offer = cashRoundingOffer(session, kind, total)
    if (offer && !roundDown) return offer.message
    // Total menor que la moneda mínima con centavos: ni exacto ni redondeable (daría $0).
    const r = cashRounding(minor(total), unit)
    if (!r.representable && r.payableMinor === BigInt(0)) return `El total ${pesos(r.totalMinor)} es menor que la moneda mínima (${pesos(unit)}); cóbralo con otro medio.`
    if (received !== null && received !== undefined && minor(received) % unit !== BigInt(0)) return 'El efectivo recibido no coincide con las denominaciones disponibles.'
  } catch {
    return 'Importe de cobro inválido.'
  }
  return ''
}

export const canonicalMoney = (x: unknown): string => formatMinor(minor(x))
