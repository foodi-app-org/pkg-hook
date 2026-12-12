import { validateProductDataExcel } from './validateProductDataExcel'

const base = { NOMBRE: 'Coca-Cola', CANTIDAD: 5, DESCRIPCION: 'Gaseosa' }
const run = (extra: Record<string, unknown>) =>
  validateProductDataExcel({ ...base, ...extra } as never, 0)

describe('validateProductDataExcel (impuesto)', () => {
  it('acepta IMPUESTO (%) y TAX (%) como alias del vat legacy', () => {
    expect(run({ 'IMPUESTO (%)': 19 })).toEqual([])
    expect(run({ 'TAX (%)': 19 })).toEqual([])
  })

  it('valida el tipo en cualquiera de los alias', () => {
    expect(run({ 'TAX (%)': true })).toEqual([
      'Producto 1: El campo TAX (%) debe ser de tipo number o string.'
    ])
  })

  it('valida CATEGORÍA IMPUESTO contra el catálogo', () => {
    expect(run({ 'CATEGORÍA IMPUESTO': 'iva_19' })).toEqual([])
    expect(run({ 'CATEGORÍA IMPUESTO': '' })).toEqual([])
    const errors = run({ 'CATEGORÍA IMPUESTO': 'IVA_21' })
    expect(errors).toHaveLength(1)
    expect(errors[0]).toContain('CATEGORÍA IMPUESTO "IVA_21" no es válida')
  })
})
