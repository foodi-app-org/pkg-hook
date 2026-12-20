import { toSupplierProductCounts } from './index'

describe('toSupplierProductCounts', () => {
  it('mapea la cantidad de artículos por proveedor, incluido el 0', () => {
    const counts = toSupplierProductCounts({ supplierProductCounts: { items: [{ thirdPartyId: 's1', total: 4 }, { thirdPartyId: 's2', total: 0 }] } })
    expect(counts.get('s1')).toBe(4)
    expect(counts.get('s2')).toBe(0)
  })

  it('sin respuesta no inventa ceros', () => {
    expect(toSupplierProductCounts(undefined).has('s1')).toBe(false)
    expect(toSupplierProductCounts({ supplierProductCounts: null }).size).toBe(0)
  })
})
