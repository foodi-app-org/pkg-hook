import { describe, expect, it } from '@jest/globals'

import { assertPaymentEvidence, type PaymentAttempt, paymentVariables, readMarker } from './cash-sale-attempt'
import { splitPayment } from './split-payment'

const nequi = { payId: 'n', name: 'Nequi', financialKind: 'DIGITAL_WALLET' }
const cash = { payId: 'c', name: 'Efectivo', financialKind: 'CASH' }
const card = { payId: 't', name: 'Tarjeta', financialKind: 'CARD' }
const split = (amount: string, change: Partial<Parameters<typeof splitPayment>[0]> = {}) =>
  splitPayment({ total: 85000, main: nequi, methods: [card, nequi, cash], verified: ['n'], choice: { payId: '', amount }, cashUnitMinor: '5000', ...change })

describe('venta con dos medios', () => {
  it('$85.000 con $30.000 en efectivo deja $55.000 para Nequi', () => {
    expect(split('30000')).toMatchObject({ payId: 'c', part: { payId: 'c', kind: 'CASH', amountMinor: '3000000' }, main: '55000.00', issue: '' })
  })

  it('ofrece primero el efectivo y nunca un medio que exige su QR', () => {
    expect(split('').options.map(({ payId }) => payId)).toEqual(['c', 't'])
    expect(split('', { main: card }).options.map(({ payId }) => payId)).toEqual(['c'])
  })

  it('sin importe, o con cero, la venta sigue siendo de un solo medio', () => {
    for (const amount of ['', ' ', '0']) expect(split(amount)).toMatchObject({ part: null, main: null, issue: '' })
  })

  it.each([['85000', 'menor que el total'], ['90000', 'menor que el total'], ['30020', 'monedas de $50'], ['abc', 'valor válido']])('%s no se puede cobrar', (amount, issue) => {
    expect(split(amount)).toMatchObject({ part: null, issue: expect.stringContaining(issue) })
  })

  it('la moneda mínima solo limita al efectivo', () => {
    expect(split('30020', { choice: { payId: 't', amount: '30020' } })).toMatchObject({ part: { kind: 'CARD', amountMinor: '3002000' }, main: '54980.00' })
  })

  it('no se ofrece si el medio elegido es efectivo, no está clasificado o no hay total', () => {
    expect(split('100', { main: cash }).options).toEqual([])
    expect(split('100', { main: { ...nequi, financialKind: 'UNKNOWN' } }).options).toEqual([])
    expect(split('100', { total: 0 }).options).toEqual([])
  })
})

describe('intento de cobro con dos medios', () => {
  const marker: PaymentAttempt = { reference: 'T-1', storeId: 's', actorId: 'a', sessionId: 'k', payId: 'n', kind: 'DIGITAL_WALLET', amountMinor: '5500000', tenderedMinor: null, changeMinor: null, split: { payId: 'c', kind: 'CASH', amountMinor: '3000000' } }
  const row = (payId: string, paymentKind: string, amount: string, change: Record<string, unknown> = {}) => ({
    status: 'CONFIRMED', direction: 'COLLECTION', sessionId: 'k', payId, paymentKind, amountAppliedMinor: amount, settlementAmountMinor: amount, roundingDeltaMinor: '0',
    cashTenderedMinor: paymentKind === 'CASH' ? amount : null, cashChangeMinor: paymentKind === 'CASH' ? '0' : null, ...change
  })
  const rows = [row('c', 'CASH', '3000000'), row('n', 'DIGITAL_WALLET', '5500000')]

  it('envía un pago por medio, con claves distintas y estables', () => {
    expect(paymentVariables(marker)).toEqual({ cashSessionId: 'k', paymentInputs: [
      { methodId: 'n', amountApplied: '55000.00', cashTendered: null, expectedChange: null, idempotencyKey: 'payment:T-1', confirmed: true },
      { methodId: 'c', amountApplied: '30000.00', cashTendered: '30000.00', expectedChange: '0.00', idempotencyKey: 'payment:T-1:2', confirmed: true }
    ] })
    expect(paymentVariables({ ...marker, split: undefined })).not.toHaveProperty('paymentInputs')
  })

  it('sobrevive a recargar y rechaza un reparto corrupto', () => {
    expect(readMarker(JSON.stringify(marker), 's')).toEqual(marker)
    for (const change of [{ amountMinor: '0' }, { amountMinor: 'x' }, { payId: 'n' }, { kind: 'RARO' }]) {
      expect(() => readMarker(JSON.stringify({ ...marker, split: { ...marker.split, ...change } }), 's')).toThrow('no verificables')
    }
  })

  it('solo da la venta por cobrada con los dos pagos exactos', () => {
    expect(() => { assertPaymentEvidence(marker, rows) }).not.toThrow()
    expect(() => { assertPaymentEvidence(marker, [rows[1]]) }).toThrow('único pago')
    expect(() => { assertPaymentEvidence(marker, [rows[1], row('c', 'CASH', '2000000')]) }).toThrow('no coincide')
    expect(() => { assertPaymentEvidence(marker, [rows[1], row('t', 'CARD', '3000000')]) }).toThrow('no coincide')
    expect(() => { assertPaymentEvidence(marker, [rows[1], { ...rows[0], status: 'PENDING' }]) }).toThrow('confirmado')
    expect(() => { assertPaymentEvidence({ ...marker, split: undefined }, rows) }).toThrow('único pago')
  })
})

describe('otro medio que dejó de estar disponible', () => {
  it('su importe no pasa al siguiente medio', () => {
    expect(split('30000', { methods: [nequi, cash], choice: { payId: 't', amount: '30000' } })).toMatchObject({ payId: 'c', part: null, main: null, issue: '' })
  })
})
