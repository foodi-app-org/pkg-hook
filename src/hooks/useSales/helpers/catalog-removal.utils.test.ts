import { planCatalogRemoval } from './catalog-removal.utils'

const product = (unitId: string | number) => ({ unitType: 'PRODUCT', unitId })
const extra = (unitId: string | number) => ({ unitType: 'EXTRA', unitId })

describe('planCatalogRemoval: productos', () => {
  it('quita la línea y avisa que se quitó de la venta', () => {
    expect(planCatalogRemoval({
      units: [product('p1')],
      cart: [{ pId: 'p1', pName: 'Arepa' }, { pId: 'p2', pName: 'Jugo' }],
      cartLocked: false
    })).toEqual({
      removePIds: ['p1'],
      removeOpenExtraIds: [],
      notices: [{ title: 'Producto eliminado', backgroundColor: 'warning', description: '«Arepa» fue eliminado del catálogo y se quitó de la venta.' }]
    })
  })

  it('con el carrito bloqueado no quita nada y no afirma que se quitó', () => {
    const plan = planCatalogRemoval({ units: [product('p1')], cart: [{ pId: 'p1', pName: 'Arepa' }], cartLocked: true })
    expect(plan.removePIds).toEqual([])
    expect(plan.notices).toEqual([{ title: 'Producto eliminado', backgroundColor: 'warning', description: '«Arepa» fue eliminado del catálogo y sigue en la venta. Quítalo antes de cobrar.' }])
  })

  it('líneas duplicadas del mismo pId: una sola remoción y un solo nombre', () => {
    const plan = planCatalogRemoval({
      units: [product('p1'), product('p1')],
      cart: [{ pId: 'p1', pName: 'Arepa' }, { pId: 'p1', pName: 'Arepa' }, { pId: 'p3', pName: 'Café' }],
      cartLocked: false
    })
    expect(plan.removePIds).toEqual(['p1'])
    expect(plan.notices.map(notice => notice.description)).toEqual(['«Arepa» fue eliminado del catálogo y se quitó de la venta.'])
  })

  it('varios productos: un aviso con todos los nombres', () => {
    const plan = planCatalogRemoval({
      units: [product('p1'), product('p3')],
      cart: [{ pId: 'p1', pName: 'Arepa' }, { pId: 'p2', pName: 'Jugo' }, { pId: 'p3', pName: 'Café' }],
      cartLocked: false
    })
    expect(plan.removePIds).toEqual(['p1', 'p3'])
    expect(plan.notices.map(notice => notice.description)).toEqual(['«Arepa, Café» fue eliminado del catálogo y se quitó de la venta.'])
  })

  it('pId numérico en el carrito y string en el evento (y al revés): coincide y conserva el pId del carrito', () => {
    expect(planCatalogRemoval({ units: [product('7')], cart: [{ pId: 7, pName: 'Pan' }], cartLocked: false }).removePIds).toEqual([7])
    expect(planCatalogRemoval({ units: [product(7)], cart: [{ pId: '7', pName: 'Pan' }], cartLocked: false }).removePIds).toEqual(['7'])
  })

  it('sin nombre usa el texto genérico', () => {
    expect(planCatalogRemoval({ units: [product('p1')], cart: [{ pId: 'p1' }], cartLocked: false }).notices[0].description)
      .toBe('Un producto fue eliminado del catálogo y se quitó de la venta.')
  })

  it('producto que no está en la venta, carrito vacío o líneas sin pId: sin cambios ni avisos', () => {
    const empty = { removePIds: [], removeOpenExtraIds: [], notices: [] }
    expect(planCatalogRemoval({ units: [product('p9')], cart: [{ pId: 'p1', pName: 'Arepa' }], cartLocked: false })).toEqual(empty)
    expect(planCatalogRemoval({ units: [product('p9')], cart: null, cartLocked: true })).toEqual(empty)
    expect(planCatalogRemoval({ units: [product('undefined')], cart: [{ pName: 'Sin id' }, null], cartLocked: false })).toEqual(empty)
  })

  it('un complemento eliminado con el mismo id que un producto no quita la línea', () => {
    expect(planCatalogRemoval({ units: [extra('p1')], cart: [{ pId: 'p1', pName: 'Arepa' }], cartLocked: false }))
      .toEqual({ removePIds: [], removeOpenExtraIds: [], notices: [] })
  })
})

describe('planCatalogRemoval: complementos', () => {
  const openExtras = [{ exPid: 'ex-1', extraName: 'Queso' }, { exPid: 'ex-2', extraName: 'Tocineta' }]

  it('solo en la lista abierta: sale de la lista y avisa que ya no está disponible', () => {
    expect(planCatalogRemoval({ units: [extra('ex-1')], cart: [{ pId: 'p1', pName: 'Arepa', dataExtra: [] }], openExtras, cartLocked: false })).toEqual({
      removePIds: [],
      removeOpenExtraIds: ['ex-1'],
      notices: [{ title: 'Complemento eliminado', backgroundColor: 'warning', description: '«Queso» fue eliminado del catálogo y ya no está disponible.' }]
    })
  })

  it('ya está en líneas de la venta: no toca las líneas y pide quitarlo (producto sin repetir)', () => {
    const cart = [
      { pId: 'p1', pName: 'Arepa', dataExtra: [{ exPid: 'ex-1', quantity: 2 }] },
      { pId: 'p1', pName: 'Arepa', dataExtra: [{ exPid: 'ex-1', quantity: 1 }] },
      { pId: 'p2', pName: 'Jugo', dataExtra: [{ exPid: 'ex-1', quantity: 0 }] }
    ]
    expect(planCatalogRemoval({ units: [extra('ex-1')], cart, openExtras, cartLocked: true })).toEqual({
      removePIds: [],
      removeOpenExtraIds: ['ex-1'],
      notices: [{ title: 'Complemento eliminado', backgroundColor: 'warning', description: '«Queso» fue eliminado del catálogo y está en la venta (Arepa). Quítalo antes de cobrar.' }]
    })
  })

  it('en la venta pero no en la lista abierta: aviso genérico', () => {
    const plan = planCatalogRemoval({ units: [extra(5)], cart: [{ pId: 'p1', pName: 'Arepa', dataExtra: [{ exPid: '5', quantity: 1 }] }], openExtras: [], cartLocked: false })
    expect(plan.removeOpenExtraIds).toEqual([])
    expect(plan.notices.map(notice => notice.description)).toEqual(['Un complemento fue eliminado del catálogo y está en la venta (Arepa). Quítalo antes de cobrar.'])
  })

  it('ni en la lista ni en la venta: sin aviso', () => {
    expect(planCatalogRemoval({ units: [extra('ex-9')], cart: [{ pId: 'p1', pName: 'Arepa', dataExtra: [{ exPid: 'ex-1', quantity: 1 }] }], openExtras, cartLocked: false }))
      .toEqual({ removePIds: [], removeOpenExtraIds: [], notices: [] })
  })

  it('producto y su complemento eliminados a la vez: la línea que sale no se cita como afectada', () => {
    const cart = [{ pId: 'p1', pName: 'Arepa', dataExtra: [{ exPid: 'ex-1', quantity: 1 }] }]
    expect(planCatalogRemoval({ units: [product('p1'), extra('ex-1')], cart, openExtras, cartLocked: false }).notices.map(notice => notice.description)).toEqual([
      '«Arepa» fue eliminado del catálogo y se quitó de la venta.',
      '«Queso» fue eliminado del catálogo y ya no está disponible.'
    ])
    expect(planCatalogRemoval({ units: [product('p1'), extra('ex-1')], cart, openExtras, cartLocked: true }).notices.map(notice => notice.description)).toEqual([
      '«Arepa» fue eliminado del catálogo y sigue en la venta. Quítalo antes de cobrar.',
      '«Queso» fue eliminado del catálogo y está en la venta (Arepa). Quítalo antes de cobrar.'
    ])
  })
})
