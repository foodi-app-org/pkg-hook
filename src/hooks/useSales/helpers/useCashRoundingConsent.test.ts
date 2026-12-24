import { reconcileRoundingConsent, roundingApplies, roundingSignature, type RoundingConsentState } from './useCashRoundingConsent'

describe('consentimiento de redondeo', () => {
  const accepted: RoundingConsentState = { consent: 'oferta-899', signature: 'venta-899|efectivo' }

  it('se conserva mientras la venta no cambie (mismo objeto, sin renders extra)', () => {
    expect(reconcileRoundingConsent(accepted, 'venta-899|efectivo')).toBe(accepted)
  })

  it('cambiar total o medio lo anula y volver al mismo valor no lo revive', () => {
    const card = reconcileRoundingConsent(accepted, 'venta-899|tarjeta')
    expect(card).toEqual({ consent: '', signature: 'venta-899|tarjeta', direction: null })
    expect(reconcileRoundingConsent(card, 'venta-899|efectivo')).toEqual({ consent: '', signature: 'venta-899|efectivo', direction: null })
  })

  it('solo aplica en efectivo, con oferta y con consentimiento', () => {
    expect(roundingApplies(true, 'cash', true)).toBe(true)
    expect(roundingApplies(true, 'non-cash', true)).toBe(false)
    expect(roundingApplies(true, 'unknown', true)).toBe(false)
    expect(roundingApplies(false, 'cash', true)).toBe(false)
    expect(roundingApplies(true, 'cash', false)).toBe(false)
  })

  it('la firma cambia con el total, el medio, la caja y la identidad del carrito', () => {
    const base = { total: 899, payId: 'cash', sessionId: 's1', pendingOrderId: null, tableSessionId: null, lines: [{ pId: 'combo', ProQuantity: 1 }] }
    const signature = roundingSignature(base)
    expect(roundingSignature({ ...base })).toBe(signature)
    expect(roundingSignature({ ...base, total: 881.02 })).not.toBe(signature)
    expect(roundingSignature({ ...base, payId: 'card' })).not.toBe(signature)
    expect(roundingSignature({ ...base, sessionId: 's2' })).not.toBe(signature)
    // Otra venta con el mismo total (orden retomada o mesa): no hereda el consentimiento.
    expect(roundingSignature({ ...base, pendingOrderId: 'orden-2' })).not.toBe(signature)
    expect(roundingSignature({ ...base, tableSessionId: 'mesa-4' })).not.toBe(signature)
    expect(roundingSignature({ ...base, lines: [{ pId: 'otro', ProQuantity: 1 }] })).not.toBe(signature)
    // Quitar el descuento devuelve el total original, pero la firma intermedia ya anuló el consentimiento.
    const accepted = { consent: 'oferta-899', signature }
    const discounted = reconcileRoundingConsent(accepted, roundingSignature({ ...base, total: 881.02 }))
    expect(reconcileRoundingConsent(discounted, signature).consent).toBe('')
  })
})
