const mockMutate = jest.fn()

jest.mock('@apollo/client', () => ({
  gql: (parts: TemplateStringsArray) => parts.join(''),
  useMutation: () => [mockMutate, { loading: false }],
  useQuery: jest.fn()
}))

import { useQuery } from '@apollo/client'

import { useSupplierPaymentMutations, useSupplierSettlementQuote } from './index'

const input = { thirdPartyId: 's1', method: 'BANK' as const, amount: '100.00', sessionId: null, reference: null, applications: [] }

describe('useSupplierPaymentMutations: errorPolicy all', () => {
  beforeEach(() => { mockMutate.mockReset() })

  it('con datos devuelve el resultado del resolver', async () => {
    mockMutate.mockResolvedValue({ data: { paySupplier: { success: true, message: null, code: null, payment: { id: 'p1' } } } })
    await expect(useSupplierPaymentMutations().paySupplier('k1', input)).resolves.toMatchObject({ success: true, payment: { id: 'p1' } })
  })

  it('errores GraphQL sin datos son un rechazo definitivo con el mensaje y código reales', async () => {
    mockMutate.mockResolvedValue({ data: null, errors: [{ message: 'Sesión vencida', extensions: { code: 'UNAUTHENTICATED' } }] })
    const mutations = useSupplierPaymentMutations()
    await expect(mutations.paySupplier('k1', input)).resolves.toEqual({ success: false, code: 'UNAUTHENTICATED', message: 'Sesión vencida', payment: null })
    await expect(mutations.applySupplierAdvance('p1', [], 'k2')).resolves.toMatchObject({ success: false, message: 'Sesión vencida' })
    await expect(mutations.voidSupplierPayment('p1', 'x')).resolves.toMatchObject({ success: false, message: 'Sesión vencida' })
  })

  it('sin código de extensión usa GRAPHQL_ERROR', async () => {
    mockMutate.mockResolvedValue({ errors: [{ message: 'Variable "$input" inválida' }] })
    await expect(useSupplierPaymentMutations().paySupplier('k1', input)).resolves.toEqual({ success: false, code: 'GRAPHQL_ERROR', message: 'Variable "$input" inválida', payment: null })
  })

  it('sin datos ni errores el resultado es incierto (undefined)', async () => {
    mockMutate.mockResolvedValue({ data: null })
    await expect(useSupplierPaymentMutations().paySupplier('k1', input)).resolves.toBeUndefined()
  })
})

describe('useSupplierPaymentMutations: anulación', () => {
  it('envía la caja que recibe el efectivo o el lote de anticipo; sin opciones, ninguno', async () => {
    mockMutate.mockReset().mockResolvedValue({ data: { voidSupplierPayment: { success: true } } })
    const { voidSupplierPayment } = useSupplierPaymentMutations()
    await voidSupplierPayment('p1', 'x')
    await voidSupplierPayment('p1', 'x', { returnSessionId: 'c2' })
    await voidSupplierPayment('p1', 'x', { advanceBatch: 'b1' })
    expect(mockMutate.mock.calls.map(([options]) => options.variables)).toEqual([
      { id: 'p1', reason: 'x', returnSessionId: null, advanceBatch: null },
      { id: 'p1', reason: 'x', returnSessionId: 'c2', advanceBatch: null },
      { id: 'p1', reason: 'x', returnSessionId: null, advanceBatch: 'b1' }
    ])
  })
})

describe('useSupplierPaymentMutations: liquidación', () => {
  beforeEach(() => { mockMutate.mockReset().mockResolvedValue({ data: { paySupplier: { success: true } } }) })
  const sent = () => mockMutate.mock.calls[0][0].variables.input

  it('un pago simple no envía campos nuevos: sigue sirviendo con un servidor anterior', async () => {
    await useSupplierPaymentMutations().paySupplier('k1', input)
    expect(Object.keys(sent()).sort()).toEqual(['amount', 'applications', 'method', 'reference', 'sessionId', 'thirdPartyId'])
  })

  it('mixto y anticipo reconocido viajan completos', async () => {
    await useSupplierPaymentMutations().paySupplier('k1', { ...input, method: 'MIXED', cashAmount: '90.00', bankReference: 'TRF', sessionId: 'c1' })
    expect(sent()).toMatchObject({ method: 'MIXED', cashAmount: '90.00', bankReference: 'TRF', sessionId: 'c1' })
    mockMutate.mockClear()
    await useSupplierPaymentMutations().paySupplier('k2', { ...input, advance: { amount: '1.00', reason: 'Sin cambio' } })
    expect(sent().advance).toEqual({ amount: '1.00', reason: 'Sin cambio' })
  })
})

describe('useSupplierSettlementQuote', () => {
  const ask = { thirdPartyId: 's1', sessionId: 'c1', amount: '104760.00' }
  it('mientras carga no expone la respuesta de otro valor', () => {
    (useQuery as jest.Mock).mockReturnValue({ data: { supplierSettlementQuote: { success: true, quote: { amount: '1.00' } } }, loading: true })
    expect(useSupplierSettlementQuote(ask)).toMatchObject({ quote: null, loading: true, errorMessage: null })
  })
  it('sin datos que consultar no pregunta; un rechazo llega como mensaje', () => {
    (useQuery as jest.Mock).mockReturnValue({ loading: false })
    expect(useSupplierSettlementQuote(null)).toMatchObject({ quote: null, errorMessage: null })
    expect((useQuery as jest.Mock).mock.calls.at(-1)?.[1]).toMatchObject({ skip: true });
    (useQuery as jest.Mock).mockReturnValue({ data: { supplierSettlementQuote: { success: false, message: 'Caja cerrada', quote: null } }, loading: false })
    expect(useSupplierSettlementQuote(ask)).toMatchObject({ quote: null, errorMessage: 'Caja cerrada' })
  })
})
