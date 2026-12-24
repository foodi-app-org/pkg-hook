import { cashRoundingChoice, cashRoundingDirectionOf, cashRoundingOffer, verifyPhysicalCheckout } from '../../useCashManagement/checkout'

import { calculateCashCheckout } from './cash-checkout.utils'
import { assertPaymentEvidence, buildPaymentAttempt, paymentVariables, readMarker } from './cash-sale-attempt'
import { roundingApplies, useCashRoundingConsent } from './useCashRoundingConsent'

// Estado de un solo useState fuera de React (entorno node): el hook se vuelve a invocar como un render.
const mockHookState: { value: unknown, initialized: boolean } = { value: undefined, initialized: false }
jest.mock('react', () => ({
  ...jest.requireActual('react'),
  useState: (initial: unknown) => {
    if (!mockHookState.initialized) { mockHookState.value = initial; mockHookState.initialized = true }
    return [mockHookState.value, (next: unknown) => { mockHookState.value = next }]
  }
}))

const session = { roundingUnitMinor: '5000', roundingRule: 'REJECT' }
const context = { reference: 'T-1', storeId: 's', actorId: 'a', sessionId: 'cs', payId: 'cash', kind: 'CASH' }

describe('redondeo de efectivo con consentimiento', () => {
  it('ofrece redondear hacia abajo solo en efectivo y si el total no es representable', () => {
    const offer = cashRoundingOffer(session, 'CASH', 8798)
    expect(offer).toMatchObject({ totalMinor: BigInt(879800), payableMinor: BigInt(875000), roundingMinor: BigInt(-4800) })
    expect(offer?.message).toBe('El total $8.798 no se puede pagar exacto en efectivo (la moneda mínima es $50). Cobra con otro medio, ajusta el precio o redondea a $8.750 (a favor del cliente) o a $8.800 (a favor del comercio).')
    expect(cashRoundingOffer(session, 'CASH', 8800)).toBeNull()
    expect(cashRoundingOffer(session, 'CARD', 8798)).toBeNull()
    // Precio no representable con descuento %: neto con centavos ($899 − 2% = $881,02).
    expect(cashRoundingOffer(session, 'CASH', 881.02)).toMatchObject({ totalMinor: BigInt(88102), payableMinor: BigInt(85000), roundingMinor: BigInt(-3102) })
    expect(cashRoundingOffer(session, 'CASH', 881.02)?.message).toContain('El total $881,02 no se puede pagar exacto')
    expect(calculateCashCheckout({ kind: 'cash', subtotal: 881.02, delivery: 0, receivedText: '', receivedMode: 'exact', hasItems: true, payableMinor: BigInt(85000) }))
      .toMatchObject({ total: 881.02, payable: 850, rounding: -31.02, received: 850, change: 0, canSubmit: true })
    // Menor que la moneda mínima: hacia abajo daría $0 (no se ofrece); solo queda hacia arriba, con consentimiento.
    expect(cashRoundingOffer(session, 'CASH', 30)).toMatchObject({ direction: 'UP', payableMinor: BigInt(5000), roundingMinor: BigInt(2000), options: { DOWN: null } })
    expect(verifyPhysicalCheckout(session, 'CASH', 30, null)).toBe('El total $30 no se puede pagar exacto en efectivo (la moneda mínima es $50). Cobra con otro medio, ajusta el precio o redondea a $50 (a favor del comercio).')
    expect(verifyPhysicalCheckout(session, 'CASH', 49.5, 50)).toMatch(/no se puede pagar exacto/)
    expect(verifyPhysicalCheckout(session, 'CASH', 49.5, 50, true)).toBe('')
    expect(verifyPhysicalCheckout(session, 'CASH', 50, 50)).toBe('')
  })

  it('sin consentimiento bloquea; con consentimiento exige efectivo en denominaciones válidas', () => {
    expect(verifyPhysicalCheckout(session, 'CASH', 8798, null)).toMatch(/no se puede pagar exacto/)
    expect(verifyPhysicalCheckout(session, 'CASH', 8798, 10000, true)).toBe('')
    expect(verifyPhysicalCheckout(session, 'CASH', 8798, 8760, true)).toMatch(/denominaciones/)
  })

  it('el cambio se calcula sobre lo que se cobra; el total de la venta no cambia', () => {
    const base = { kind: 'cash' as const, subtotal: 8798, delivery: 0, receivedText: '10.000', hasItems: true }
    const rounded = calculateCashCheckout({ ...base, payableMinor: BigInt(875000) })
    expect(rounded).toMatchObject({ total: 8798, payable: 8750, rounding: -48, change: 1250, canSubmit: true })
    const exact = calculateCashCheckout({ ...base, receivedMode: 'exact', payableMinor: BigInt(875000) })
    expect(exact).toMatchObject({ received: 8750, change: 0 })
    // Hacia arriba (a favor del comercio): el cliente paga el múltiplo superior y el cambio se mide contra eso.
    expect(calculateCashCheckout({ ...base, payableMinor: BigInt(880000) })).toMatchObject({ total: 8798, payable: 8800, rounding: 2, change: 1200, canSubmit: true })
    expect(calculateCashCheckout({ ...base, receivedText: '8.798', payableMinor: BigInt(880000) })).toMatchObject({ missing: 2, canSubmit: false })
    expect(calculateCashCheckout({ ...base, receivedMode: 'exact', payableMinor: BigInt(880000) })).toMatchObject({ received: 8800, change: 0 })
    // Nunca a $0 ni fuera de efectivo.
    expect(calculateCashCheckout({ ...base, payableMinor: BigInt(0) })).toMatchObject({ payable: 8798, rounding: 0 })
    expect(calculateCashCheckout({ ...base, kind: 'non-cash', payableMinor: BigInt(875000) })).toMatchObject({ payable: 8798, rounding: 0 })
  })

  it('el intento de pago declara el consentimiento y la evidencia lo verifica', () => {
    const marker = buildPaymentAttempt({ ...context, total: 8798, received: 10000, change: 1250, payable: 8750 })
    expect(marker).toMatchObject({ amountMinor: '879800', settlementMinor: '875000', tenderedMinor: '1000000', changeMinor: '125000' })
    expect(paymentVariables(marker).paymentInput).toMatchObject({ amountApplied: '8798.00', cashTendered: '10000.00', expectedChange: '1250.00', cashRounding: 'DOWN' })
    expect(() => buildPaymentAttempt({ ...context, total: 8798, received: 10000, change: 1250 })).toThrow('Efectivo y vuelto no coinciden')
    expect(() => buildPaymentAttempt({ ...context, total: 8798, received: 10000, change: 1250, payable: 0 })).toThrow('cobro en cero')

    const restored = readMarker(JSON.stringify(marker), 's')
    expect(restored).toEqual(marker)
    const evidence = { status: 'CONFIRMED', direction: 'COLLECTION', sessionId: 'cs', payId: 'cash', paymentKind: 'CASH', amountAppliedMinor: '879800', settlementAmountMinor: '875000', roundingDeltaMinor: '-4800', cashTenderedMinor: '1000000', cashChangeMinor: '125000' }
    expect(() => { assertPaymentEvidence(restored!, [evidence]) }).not.toThrow()
    expect(() => { assertPaymentEvidence(restored!, [{ ...evidence, settlementAmountMinor: '879800' }]) }).toThrow('La evidencia no coincide')
    expect(() => { assertPaymentEvidence(restored!, [{ ...evidence, roundingDeltaMinor: '0' }]) }).toThrow('La evidencia no coincide')
    // Marcadores corruptos fallan con el mensaje controlado.
    expect(() => readMarker(JSON.stringify({ ...marker, amountMinor: '1.5' }), 's')).toThrow('Importes pendientes no verificables')
    expect(() => readMarker(JSON.stringify({ ...marker, settlementMinor: '900000' }), 's')).toThrow('Importes pendientes no verificables')
    expect(() => readMarker(JSON.stringify({ ...marker, settlementMinor: '0' }), 's')).toThrow('Importes pendientes no verificables')
  })

  it('aceptar o quitar el redondeo no hace nada con la operación de caja bloqueada o una venta en vuelo', () => {
    const offer = cashRoundingOffer(session, 'CASH', 8798)
    const base = { kind: 'cash' as const, subtotal: 8798, delivery: 0, receivedText: '10.000', hasItems: true }
    const payable = (active: boolean): number => calculateCashCheckout(roundingApplies(true, 'cash', active) ? { ...base, payableMinor: offer?.payableMinor } : base).payable
    let locked = true
    const render = (): ReturnType<typeof useCashRoundingConsent> => useCashRoundingConsent('oferta-8798', 'venta-8798|efectivo', () => locked)
    mockHookState.initialized = false

    render().accept()
    expect(render().active).toBe(false)
    expect(payable(render().active)).toBe(8798)

    locked = false
    render().accept()
    expect(render().active).toBe(true)
    expect(payable(render().active)).toBe(8750)

    locked = true
    render().clear()
    expect(render().active).toBe(true)
    locked = false
    render().clear()
    expect(render().active).toBe(false)
  })

  it('ofrece ambos sentidos y propone el configurado en el comercio', () => {
    const down = cashRoundingOffer(session, 'CASH', 8798)
    const up = cashRoundingOffer(session, 'CASH', 8798, 'UP')
    expect(down).toMatchObject({ direction: 'DOWN', payableMinor: BigInt(875000), roundingMinor: BigInt(-4800) })
    expect(up).toMatchObject({ direction: 'UP', payableMinor: BigInt(880000), roundingMinor: BigInt(200) })
    // Las opciones y el mensaje no dependen del sentido propuesto.
    expect(up?.options).toEqual(down?.options)
    expect(up?.message).toBe(down?.message)
    expect(down?.options).toEqual({
      DOWN: { direction: 'DOWN', payableMinor: BigInt(875000), roundingMinor: BigInt(-4800) },
      UP: { direction: 'UP', payableMinor: BigInt(880000), roundingMinor: BigInt(200) }
    })
    // El cajero puede elegir el otro sentido en la venta; sin elección vale el propuesto.
    expect(cashRoundingChoice(down!, 'UP').payableMinor).toBe(BigInt(880000))
    expect(cashRoundingChoice(up!, null).direction).toBe('UP')
    // Hacia abajo imposible ($0): elegirlo cae en el propuesto (hacia arriba).
    expect(cashRoundingChoice(cashRoundingOffer(session, 'CASH', 30)!, 'DOWN').direction).toBe('UP')
    expect(cashRoundingDirectionOf('UP')).toBe('UP')
    expect(cashRoundingDirectionOf(undefined)).toBe('DOWN')
    expect(cashRoundingDirectionOf('NEAREST')).toBe('DOWN')
  })

  it('redondeo hacia arriba: el intento declara UP y la evidencia lleva delta positivo', () => {
    const marker = buildPaymentAttempt({ ...context, total: 8798, received: 10000, change: 1200, payable: 8800 })
    expect(marker).toMatchObject({ amountMinor: '879800', settlementMinor: '880000', tenderedMinor: '1000000', changeMinor: '120000' })
    expect(paymentVariables(marker).paymentInput).toMatchObject({ amountApplied: '8798.00', cashTendered: '10000.00', expectedChange: '1200.00', cashRounding: 'UP' })
    // El vuelto se mide contra lo redondeado, no contra el total.
    expect(() => buildPaymentAttempt({ ...context, total: 8798, received: 10000, change: 1202, payable: 8800 })).toThrow('Efectivo y vuelto no coinciden')
    expect(() => buildPaymentAttempt({ ...context, kind: 'CARD', total: 8798, received: null, change: 0, payable: 8800 })).toThrow('Solo el efectivo admite redondeo')
    const restored = readMarker(JSON.stringify(marker), 's')
    expect(restored).toEqual(marker)
    const evidence = { status: 'CONFIRMED', direction: 'COLLECTION', sessionId: 'cs', payId: 'cash', paymentKind: 'CASH', amountAppliedMinor: '879800', settlementAmountMinor: '880000', roundingDeltaMinor: '200', cashTenderedMinor: '1000000', cashChangeMinor: '120000' }
    expect(() => { assertPaymentEvidence(restored!, [evidence]) }).not.toThrow()
    expect(() => { assertPaymentEvidence(restored!, [{ ...evidence, roundingDeltaMinor: '-4800', settlementAmountMinor: '875000' }]) }).toThrow('La evidencia no coincide')
  })

  it('el consentimiento recuerda el sentido elegido y cambiarlo es aceptar de nuevo', () => {
    const render = (): ReturnType<typeof useCashRoundingConsent> => useCashRoundingConsent('oferta-8798', 'venta-8798|efectivo', () => false, 'UP')
    mockHookState.initialized = false
    expect(render().direction).toBeNull()
    render().accept()
    expect(render()).toMatchObject({ active: true, direction: 'UP' })
    render().accept('DOWN')
    expect(render()).toMatchObject({ active: true, direction: 'DOWN' })
    render().clear()
    expect(render()).toMatchObject({ active: false, direction: null })
  })

  it('sin redondeo el intento queda igual que antes (compatibilidad)', () => {
    const marker = buildPaymentAttempt({ ...context, total: 8800, received: 10000, change: 1200 })
    expect(marker.settlementMinor).toBeUndefined()
    expect(paymentVariables(marker).paymentInput).not.toHaveProperty('cashRounding')
    // Un marcador anterior sin settlementMinor sigue siendo recuperable.
    expect(readMarker(JSON.stringify(marker), 's')).toEqual(marker)
    expect(paymentVariables({ ...marker, settlementMinor: marker.amountMinor }).paymentInput).not.toHaveProperty('cashRounding')
  })
})

describe('PAY-5: referencia de autorización en tarjeta/transferencia', () => {
  const base = { reference: 'T-1', storeId: 's', actorId: 'a', sessionId: 'cs', payId: 'card', total: 11900, received: null, change: 0 }
  it.each(['CARD', 'BANK_TRANSFER'])('%s sin referencia se cobra (opcional); con referencia viaja en el marcador y en la mutación', kind => {
    expect(paymentVariables(buildPaymentAttempt({ ...base, kind })).paymentInput).not.toHaveProperty('authorizationReference')
    expect(paymentVariables(buildPaymentAttempt({ ...base, kind, authorizationReference: '   ' })).paymentInput).not.toHaveProperty('authorizationReference')
    const marker = buildPaymentAttempt({ ...base, kind, authorizationReference: ' AUT-77 ' })
    expect(marker.authorizationReference).toBe('AUT-77')
    expect(paymentVariables(marker).paymentInput).toMatchObject({ authorizationReference: 'AUT-77' })
    expect(readMarker(JSON.stringify(marker), 's')).toMatchObject({ authorizationReference: 'AUT-77' })
  })
  it('otros medios y venta en cero tampoco la exigen', () => {
    expect(paymentVariables(buildPaymentAttempt({ ...base, kind: 'DIGITAL_WALLET' })).paymentInput).not.toHaveProperty('authorizationReference')
    expect(() => buildPaymentAttempt({ ...base, kind: 'CARD', total: 0 })).not.toThrow()
  })
})
