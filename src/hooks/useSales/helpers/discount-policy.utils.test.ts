import { discountCapMessage, discountPolicyViolation } from './discount-policy.utils'

describe('discountPolicyViolation (D-12)', () => {
  const cashier = { canApprove: false, maxPercent: 10 }

  it('sin política o con orders.approve no limita', () => {
    expect(discountPolicyViolation(undefined, { type: 'PERCENT', value: 100 }, 10000)).toBeNull()
    expect(discountPolicyViolation({ canApprove: true, maxPercent: 0 }, { type: 'PERCENT', value: 100 }, 10000)).toBeNull()
  })

  it('PERCENT: 5 % y 10 % pasan; 15 % y 10,01 % no', () => {
    expect(discountPolicyViolation(cashier, { type: 'PERCENT', value: 5 }, 10000)).toBeNull()
    expect(discountPolicyViolation(cashier, { type: 'PERCENT', value: 10 }, 10000)).toBeNull()
    expect(discountPolicyViolation(cashier, { type: 'PERCENT', value: 15 }, 10000)).toBe(discountCapMessage(10))
    expect(discountPolicyViolation(cashier, { type: 'PERCENT', value: 10.01 }, 10000)).toBe(discountCapMessage(10))
  })

  it('AMOUNT como % exacto del elegible: 1.250 de 10.000 con tope 12,5 % pasa; 1.250,01 no', () => {
    const policy = { canApprove: false, maxPercent: 12.5 }
    expect(discountPolicyViolation(policy, { type: 'AMOUNT', value: 1250 }, 10000)).toBeNull()
    expect(discountPolicyViolation(policy, { type: 'AMOUNT', value: 1250.01 }, 10000)).toBe(discountCapMessage(12.5))
  })

  it('el umbral configurado cambia el resultado y quitar el descuento siempre se permite', () => {
    expect(discountPolicyViolation({ canApprove: false, maxPercent: 20 }, { type: 'PERCENT', value: 15 }, 10000)).toBeNull()
    expect(discountPolicyViolation({ canApprove: false, maxPercent: 0 }, { type: 'PERCENT', value: 5 }, 10000)).toBe(discountCapMessage(0))
    expect(discountPolicyViolation({ canApprove: false, maxPercent: 0 }, { type: 'PERCENT', value: 0 }, 10000)).toBeNull()
  })
})
