import { AUTHORIZATION_REFERENCE_REQUIRED, authorizationReferenceIssue, paymentChoices, paymentGate, resolveFinancialMethod } from './checkout-readiness'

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

// RT-04-01 (PAY-5): tarjeta/transferencia sin referencia no se puede confirmar ni enviar; el motivo es visible.
describe('authorization reference gate', () => {
  const base = { enabled: true, known: true, locked: false, issue: '', amountIssue: '', baseReady: true, baseMessage: '', confirmed: true, zero: false }
  it('requires the reference only for required methods with an amount', () => {
    expect(authorizationReferenceIssue({ required: true, reference: '', total: 1899 })).toBe(AUTHORIZATION_REFERENCE_REQUIRED)
    expect(authorizationReferenceIssue({ required: true, reference: '   ', total: 1899 })).toBe(AUTHORIZATION_REFERENCE_REQUIRED)
    expect(authorizationReferenceIssue({ required: true, reference: 'TRX-1', total: 1899 })).toBe('')
    expect(authorizationReferenceIssue({ required: true, reference: '', total: 0 })).toBe('')
    expect(authorizationReferenceIssue({ required: false, reference: '', total: 1899 })).toBe('')
  })
  it('blocks confirmation and submit while the reference is missing', () => {
    const gate = paymentGate({ ...base, referenceIssue: AUTHORIZATION_REFERENCE_REQUIRED })
    expect(gate).toMatchObject({ ready: false, confirmed: false, canSubmit: false, message: AUTHORIZATION_REFERENCE_REQUIRED })
    expect(paymentGate({ ...base, referenceIssue: '' })).toMatchObject({ ready: true, confirmed: true, canSubmit: true })
  })
})
