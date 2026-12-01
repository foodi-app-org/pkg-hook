import { TAX_CODE_IGNORED_MESSAGE, useUpdateMultipleProducts } from './index'

const mockMutate = jest.fn()
jest.mock('@apollo/client', () => ({
  ...jest.requireActual('@apollo/client'),
  useMutation: () => [mockMutate, { data: undefined, loading: false, error: undefined }]
}))
jest.mock('../useCategoriesProduct', () => ({ useCategoriesProduct: () => [[]] }))

const row = { PRECIO_AL_PUBLICO: 1000, DESCRIPTION: 'd', NAME: 'Agua', QUANTITY: 1, BARCODE: '1', 'CATEGORÍA IMPUESTO': 'IVA_19' }
const sentInput = () => mockMutate.mock.calls.at(-1)?.[0].variables.input

describe('R2.08 carga masiva: taxCode solo con permiso fiscal', () => {
  beforeEach(() => { mockMutate.mockReset(); mockMutate.mockResolvedValue({ data: { updateMultipleProducts: [{}] } }) })

  it('sin permiso: no envía taxCode y avisa', async () => {
    const sendNotification = jest.fn()
    // El hook solo usa useMutation y useCategoriesProduct (mockeados): se llama directo.
    await useUpdateMultipleProducts({ sendNotification, canManageTax: false }).updateProducts([row])
    expect(sentInput()[0]).not.toHaveProperty('taxCode')
    expect(sendNotification).toHaveBeenCalledWith(expect.objectContaining({ description: TAX_CODE_IGNORED_MESSAGE }))
  })
  it('con permiso: envía taxCode sin aviso', async () => {
    const sendNotification = jest.fn()
    // El hook solo usa useMutation y useCategoriesProduct (mockeados): se llama directo.
    await useUpdateMultipleProducts({ sendNotification, canManageTax: true }).updateProducts([row])
    expect(sentInput()[0]).toMatchObject({ taxCode: 'IVA_19' })
    expect(sendNotification).not.toHaveBeenCalled()
  })
  it('sin permiso y sin categoría en la fila: no avisa', async () => {
    const sendNotification = jest.fn()
    // El hook solo usa useMutation y useCategoriesProduct (mockeados): se llama directo.
    await useUpdateMultipleProducts({ sendNotification, canManageTax: false }).updateProducts([{ ...row, 'CATEGORÍA IMPUESTO': '' }])
    expect(sendNotification).not.toHaveBeenCalled()
  })
})
