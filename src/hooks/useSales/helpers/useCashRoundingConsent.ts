import { useState } from 'react'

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

/** Consentimiento aceptado y firma de la venta en la que se aceptó. */
export interface RoundingConsentState { consent: string, signature: string }

/**
 * Descarta el consentimiento si la firma de la venta cambió desde que se registró.
 * Puro: mismo estado si nada cambió (no provoca renders extra).
 * @param state Estado actual.
 * @param signature Firma vigente (total, medio de pago, caja).
 * @returns Estado conciliado.
 */
export const reconcileRoundingConsent = (state: RoundingConsentState, signature: string): RoundingConsentState =>
  state.signature === signature ? state : { consent: '', signature }

/**
 * Consentimiento del cajero para redondear el efectivo de ESTA venta.
 * Vale solo para la oferta aceptada y se anula en cuanto cambia la firma de la venta:
 * volver al mismo total o medio exige aceptar de nuevo.
 * @param offerKey Identidad de la oferta vigente ('' si no hay oferta).
 * @param signature Firma de la venta.
 * @param isLocked true mientras la operación de caja está bloqueada o hay una venta en vuelo: accept/clear no hacen nada.
 * @returns Estado y acciones del consentimiento.
 */
export function useCashRoundingConsent (offerKey: string, signature: string, isLocked: () => boolean): { active: boolean, accept: () => void, clear: () => void } {
  const [state, setState] = useState<RoundingConsentState>({ consent: '', signature })
  const current = reconcileRoundingConsent(state, signature)
  // Ajuste durante el render (patrón de React para derivar de props previas): sin efecto ni frame intermedio.
  if (current !== state) setState(current)
  return {
    active: offerKey !== '' && current.consent === offerKey,
    accept: () => { if (offerKey !== '' && !isLocked()) setState({ consent: offerKey, signature }) },
    clear: () => { if (!isLocked()) setState({ consent: '', signature }) }
  }
}
