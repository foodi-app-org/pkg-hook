import { paymentChoices, resolveFinancialMethod } from './checkout-readiness'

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
