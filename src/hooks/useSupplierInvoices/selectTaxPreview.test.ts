import { selectTaxPreview, type SupplierInvoiceTaxPreview, type SupplierInvoiceTaxPreviewInput } from './index'

const input = { thirdPartyId: 's-1', docKind: 'ELECTRONIC_INVOICE', issueDate: '2026-12-18', lines: [{ key: 'PRODUCT:p-1', qty: 1, unitPrice: '100.00' }] } as unknown as SupplierInvoiceTaxPreviewInput
const preview = (total: string) => ({ subtotal: total, tax: '0.00', deductible: '0.00', nonRecoverable: '0.00', total, tolerance: '1.00', lines: [] }) as unknown as SupplierInvoiceTaxPreview
const ok = (total: string) => ({ supplierInvoiceTaxPreview: { success: true, preview: preview(total) } })

describe('selectTaxPreview', () => {
  it('usa la respuesta vigente', () => {
    expect(selectTaxPreview(input, ok('100.00'), ok('50.00'), undefined)).toEqual({ preview: preview('100.00'), errorMessage: null })
  })

  it('mientras carga conserva la vista previa anterior', () => {
    expect(selectTaxPreview(input, undefined, ok('50.00'), undefined).preview?.total).toBe('50.00')
  })

  it('con error no devuelve la vista previa anterior (corresponde a otras líneas)', () => {
    expect(selectTaxPreview(input, undefined, ok('50.00'), { message: 'Network error' })).toEqual({ preview: null, errorMessage: 'Network error' })
  })

  it('un rechazo del servidor expone su mensaje', () => {
    const rejected = { supplierInvoiceTaxPreview: { success: false, message: 'Sin permiso', preview: null } }
    expect(selectTaxPreview(input, rejected, undefined, undefined)).toEqual({ preview: null, errorMessage: 'Sin permiso' })
  })

  it('sin líneas no hay vista previa', () => {
    expect(selectTaxPreview({ ...input, lines: [] }, ok('100.00'), undefined, undefined).preview).toBeNull()
    expect(selectTaxPreview(null, ok('100.00'), undefined, undefined).preview).toBeNull()
  })
})
