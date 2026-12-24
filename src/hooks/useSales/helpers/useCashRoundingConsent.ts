import { useState } from 'react'

import type { CashRoundingDirection } from '../../useCashManagement/checkout'

/**
 * El redondeo aplica solo con oferta vigente, medio resuelto en efectivo y consentimiento activo.
 * @param hasOffer Hay oferta para el total actual.
 * @param paymentKind Clase del medio de pago resuelto.
 * @param consentActive El cajero aceptó esta oferta.
 * @returns true si se cobra el importe redondeado.
 */
export const roundingApplies = (hasOffer: boolean, paymentKind: string, consentActive: boolean): boolean =>
  hasOffer && paymentKind === 'cash' && consentActive

/**
 * Firma de la venta a la que pertenece un consentimiento: total, medio, caja y la identidad del
 * carrito (orden retomada, mesa y líneas). Cualquier cambio exige volver a aceptar.
 * @param input Datos de la venta.
 * @param input.total Total de la venta.
 * @param input.payId Medio de pago.
 * @param input.sessionId Sesión de caja.
 * @param input.pendingOrderId Orden retomada.
 * @param input.tableSessionId Sesión de mesa.
 * @param input.lines Líneas del carrito.
 * @returns Firma estable para las mismas entradas.
 */
export const roundingSignature = (input: {
  total: number
  payId: unknown
  sessionId: unknown
  pendingOrderId?: unknown
  tableSessionId?: unknown
  lines: ReadonlyArray<{ pId?: unknown; ProQuantity?: unknown }>
}): string => JSON.stringify([
  input.total, input.payId ?? null, input.sessionId ?? null, input.pendingOrderId ?? null, input.tableSessionId ?? null,
  input.lines.map(line => `${String(line.pId ?? '')}:${String(line.ProQuantity ?? '')}`)
])

/** Consentimiento aceptado (oferta y sentido) y firma de la venta en la que se aceptó. */
export interface RoundingConsentState { consent: string, signature: string, direction?: CashRoundingDirection | null }

/**
 * Descarta el consentimiento si la firma de la venta cambió desde que se registró.
 * Puro: mismo estado si nada cambió (no provoca renders extra).
 * @param state Estado actual.
 * @param signature Firma vigente (total, medio de pago, caja).
 * @returns Estado conciliado.
 */
export const reconcileRoundingConsent = (state: RoundingConsentState, signature: string): RoundingConsentState =>
  state.signature === signature ? state : { consent: '', signature, direction: null }

/**
 * Consentimiento del cajero para redondear el efectivo de ESTA venta, con el sentido que eligió
 * (hacia abajo a favor del cliente, hacia arriba a favor del comercio).
 * Vale solo para la oferta aceptada y se anula en cuanto cambia la firma de la venta:
 * volver al mismo total o medio exige aceptar de nuevo. Cambiar de sentido es aceptar otra vez.
 * @param offerKey Identidad de la oferta vigente ('' si no hay oferta).
 * @param signature Firma de la venta.
 * @param isLocked true mientras la operación de caja está bloqueada o hay una venta en vuelo: accept/clear no hacen nada.
 * @param preferred Sentido que se acepta cuando `accept` no indica uno (el configurado en el comercio).
 * @returns Estado y acciones del consentimiento; `direction` es null si no hay consentimiento activo.
 */
export function useCashRoundingConsent (offerKey: string, signature: string, isLocked: () => boolean, preferred: CashRoundingDirection = 'DOWN'): { active: boolean, direction: CashRoundingDirection | null, accept: (direction?: CashRoundingDirection) => void, clear: () => void } {
  const [state, setState] = useState<RoundingConsentState>({ consent: '', signature, direction: null })
  const current = reconcileRoundingConsent(state, signature)
  // Ajuste durante el render (patrón de React para derivar de props previas): sin efecto ni frame intermedio.
  if (current !== state) setState(current)
  const active = offerKey !== '' && current.consent === offerKey
  return {
    active,
    direction: active ? current.direction ?? preferred : null,
    accept: (direction?: CashRoundingDirection) => {
      if (offerKey !== '' && !isLocked()) setState({ consent: offerKey, signature, direction: direction === 'UP' || direction === 'DOWN' ? direction : preferred })
    },
    clear: () => { if (!isLocked()) setState({ consent: '', signature, direction: null }) }
  }
}
