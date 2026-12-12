import { paymentChoices, paymentGate, resolveFinancialMethod } from './checkout-readiness'

describe('checkout-readiness with an unreadable catalog', () => {
  it('paymentChoices tolerates null catalogs (role without cash access)', () => {
    expect(paymentChoices(null, null, true)).toEqual([])
    expect(paymentChoices(null, null, false)).toEqual([])
    expect(paymentChoices([{ payId: 'p1', name: 'Efectivo', icon: 'IconCash' }], null, false))
      .toEqual([{ id: 'p1', name: 'Efectivo', icon: 'IconCash' }])
  })

  it('resolveFinancialMethod reports a missing method instead of throwing', () => {
    expect(resolveFinancialMethod(null, 'p1').kind).toBeUndefined()
    expect(resolveFinancialMethod(undefined, 'p1').issue).toMatch(/catálogo/)
  })
})

// PAY-5: la referencia de autorización es opcional: no participa en la compuerta de cobro.
describe('authorization reference is optional', () => {
  it('a card/transfer sale without reference can be confirmed and submitted', () => {
    const gate = paymentGate({ enabled: true, known: true, locked: false, issue: '', amountIssue: '', baseReady: true, baseMessage: '', confirmed: true, zero: false })
    expect(gate).toMatchObject({ ready: true, confirmed: true, canSubmit: true, message: '' })
  })
})
