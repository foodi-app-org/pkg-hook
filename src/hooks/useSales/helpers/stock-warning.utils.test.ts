import { cartSignature, stockWarnings } from './stock-warning.utils'

const line = { pId: 'p', pName: 'Gaseosa', ProQuantity: 5, manageStock: true, stock: 5 }
const changed = new Set(['p'])

describe('aviso de existencias que bajaron durante la venta', () => {
  it('avisa una vez por línea y otra solo si volvió a faltar', () => {
    const warned = new Set<string>()
    expect(stockWarnings([line], changed, warned)).toEqual([])
    expect(stockWarnings([{ ...line, stock: 2 }], changed, warned)).toEqual(['Gaseosa: la venta lleva 5 y solo quedan 2. Ajusta la cantidad antes de cobrar.'])
    expect(stockWarnings([{ ...line, stock: 0 }], changed, warned)).toEqual([])
    expect(stockWarnings([line], changed, warned)).toEqual([])
    expect(stockWarnings([{ ...line, stock: 0 }], changed, warned)).toEqual([expect.stringMatching(/ya no quedan unidades/)])
  })

  it('no avisa sin control de inventario ni por productos que no cambiaron', () => {
    expect(stockWarnings([{ ...line, manageStock: false, stock: 0 }], changed, new Set())).toEqual([])
    expect(stockWarnings([{ ...line, stock: 0 }], new Set(['otro']), new Set())).toEqual([])
  })

  it('la firma distingue cantidades, no existencias', () => {
    expect(cartSignature([{ ...line, stock: 0 }])).toBe(cartSignature([line]))
    expect(cartSignature([{ ...line, ProQuantity: 4 }])).not.toBe(cartSignature([line]))
  })
})
