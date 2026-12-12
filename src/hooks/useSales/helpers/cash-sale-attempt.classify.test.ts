import { classifySaleResponse } from './cash-sale-attempt'

// RT-06-04: un rechazo definitivo del back (datos inválidos) libera el POS; solo lo ambiguo exige verificar.
describe('classifySaleResponse', () => {
  const failure = (message: string) => ({ data: { registerSalesStore: { success: false, message, data: null } } })
  it('treats a sale validation rejection as REJECTED (POS can fix and retry)', () => {
    expect(classifySaleResponse(failure('La venta no se registró: product p1.quantity: expected positive integer'), 'T-1')).toBe('REJECTED')
    expect(classifySaleResponse(failure('La venta no se registró: Discount percentage exceeds 100'), 'T-1')).toBe('REJECTED')
  })
  it('keeps the ambiguous wording as UNKNOWN', () => {
    expect(classifySaleResponse(failure('Verifica el pago original: no fue posible confirmar el resultado'), 'T-1')).toBe('UNKNOWN')
  })
})
