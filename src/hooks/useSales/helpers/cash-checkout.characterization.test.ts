/**
 * Caracterización (Fase 1 del checkout): fija el comportamiento válido actual de
 * `calculateCashCheckout` antes de rediseñar el cobro. Si una prueba cambia, el cambio
 * de regla debe estar decidido y documentado (Checkout-POS-fase0-diagnostico).
 */
import { calculateCashCheckout, TIP_ABOVE_SALE } from './cash-checkout.utils'

const cash = (subtotal: unknown, receivedText: string, extra: Partial<Parameters<typeof calculateCashCheckout>[0]> = {}) =>
  calculateCashCheckout({ kind: 'cash', subtotal, delivery: 0, receivedText, hasItems: true, ...extra })

describe('checkout de efectivo: caracterización', () => {
  it('efectivo exacto: sin cambio ni faltante, enviable', () => {
    expect(cash(25000, '', { receivedMode: 'exact' })).toMatchObject({
      total: 25000, received: 25000, receivedText: '25000,00', change: 0, missing: 0, canSubmit: true, message: ''
    })
  })

  it('efectivo insuficiente: informa el faltante y bloquea', () => {
    expect(cash(25000, '20000')).toMatchObject({ received: 20000, missing: 5000, change: 0, canSubmit: false, message: 'El efectivo recibido es insuficiente.' })
  })

  it('efectivo superior al total: calcula el cambio exacto', () => {
    expect(cash(23750, '50000')).toMatchObject({ change: 26250, missing: 0, canSubmit: true })
  })

  it('cambio con decimales sin error de punto flotante', () => {
    expect(cash(0.3, '0,6')).toMatchObject({ change: 0.3, canSubmit: true })
    expect(cash(19999.99, '20000')).toMatchObject({ change: 0.01, canSubmit: true })
  })

  it('sin efectivo ingresado: pide el monto', () => {
    expect(cash(1000, '')).toMatchObject({ received: null, canSubmit: false, message: 'Ingresa el efectivo recibido.' })
  })

  it.each(['abc', '-100', '1000,123', '1.00.0'])('monto inválido %s: bloquea', text => {
    expect(cash(1000, text)).toMatchObject({ received: null, canSubmit: false, message: 'Ingresa un monto válido con máximo dos decimales.' })
  })

  it('acepta miles con punto (formato es-CO)', () => {
    expect(cash(1000, '1.500')).toMatchObject({ received: 1500, change: 500, canSubmit: true })
  })

  it('venta de $0 (descuento del 100 %): enviable sin pedir efectivo', () => {
    expect(cash(0, '')).toMatchObject({ total: 0, received: null, canSubmit: true, message: '' })
  })

  it('venta de $0 con medio no efectivo: enviable', () => {
    expect(calculateCashCheckout({ kind: 'non-cash', subtotal: 0, delivery: 0, receivedText: '', hasItems: true })).toMatchObject({ total: 0, canSubmit: true })
  })

  it('medio no efectivo: no usa el recibido ni calcula cambio', () => {
    expect(calculateCashCheckout({ kind: 'non-cash', subtotal: 5000, delivery: 0, receivedText: '9000', hasItems: true }))
      .toMatchObject({ received: null, receivedText: '', change: 0, canSubmit: true })
  })

  it('medio desconocido: exige seleccionar uno válido', () => {
    expect(calculateCashCheckout({ kind: 'unknown', subtotal: 5000, delivery: 0, receivedText: '', hasItems: true }))
      .toMatchObject({ canSubmit: false, message: 'Selecciona un método de pago válido.' })
  })

  it('carrito vacío: nunca enviable', () => {
    expect(cash(0, '', { hasItems: false })).toMatchObject({ canSubmit: false, total: 0, message: 'Agrega al menos un producto.' })
  })

  it('total = subtotal + domicilio + propina', () => {
    expect(cash(10000, '', { delivery: 3000, tip: 1000, receivedMode: 'exact' })).toMatchObject({ total: 14000, received: 14000, canSubmit: true })
  })

  it('regla vigente: propina mayor que la venta bloquea (igual que el back)', () => {
    expect(cash(1000, '', { tip: 1001, receivedMode: 'exact' })).toMatchObject({ canSubmit: false, message: TIP_ABOVE_SALE })
    expect(cash(1000, '', { tip: 1000, receivedMode: 'exact' })).toMatchObject({ canSubmit: true })
  })

  it('importes con más de dos decimales: falla cerrado', () => {
    expect(cash(10.001, '20')).toMatchObject({ amountsValid: false, canSubmit: false })
  })

  it('mensaje de integridad del carrito: bloquea aunque el efectivo alcance', () => {
    expect(cash(1000, '1000', { integrityMessage: 'Los importes del carrito no coinciden.' }))
      .toMatchObject({ amountsValid: false, canSubmit: false, message: 'Los importes del carrito no coinciden.' })
  })

  it('bloqueo externo (caja): prevalece sobre un cobro válido', () => {
    expect(cash(1000, '1000', { blockingMessage: 'Abre la caja.' })).toMatchObject({ canSubmit: false, message: 'Abre la caja.' })
  })

  it('importe grande ($100.000.000) exacto', () => {
    expect(cash(100000000, '100.000.000')).toMatchObject({ total: 100000000, change: 0, canSubmit: true })
  })

  it('cambio por encima del límite técnico: bloquea', () => {
    expect(cash(1, '99999999999')).toMatchObject({ canSubmit: false, message: 'El vuelto supera el límite permitido.' })
  })
})
