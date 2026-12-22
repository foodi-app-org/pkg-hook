import { cartAffectedByCatalogUpdate } from './catalog-update.utils'

describe('cartAffectedByCatalogUpdate', () => {
  const cart = [{ pId: 'p1' }, { pId: 42 }, null]
  it('solo productos que están en la venta', () => {
    expect(cartAffectedByCatalogUpdate([{ unitType: 'PRODUCT', unitId: 'p1' }], cart)).toBe(true)
    expect(cartAffectedByCatalogUpdate([{ unitType: 'PRODUCT', unitId: '42' }], cart)).toBe(true)
    expect(cartAffectedByCatalogUpdate([{ unitType: 'PRODUCT', unitId: 'p9' }], cart)).toBe(false)
  })
  it('complementos, unidades vacías o carrito vacío no reprecian', () => {
    expect(cartAffectedByCatalogUpdate([{ unitType: 'EXTRA', unitId: 'p1' }], cart)).toBe(false)
    expect(cartAffectedByCatalogUpdate([], cart)).toBe(false)
    expect(cartAffectedByCatalogUpdate([{ unitType: 'PRODUCT', unitId: 'p1' }], [])).toBe(false)
    expect(cartAffectedByCatalogUpdate([{ unitType: 'PRODUCT', unitId: 'p1' }], null)).toBe(false)
  })
})
