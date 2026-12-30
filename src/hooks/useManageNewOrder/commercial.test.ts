import { mapInboxDetail, mapInboxSummary, type InboxSaleSnapshot } from './commercial'
import { INBOX_COMMERCIAL_SUMMARY } from './queries'

const snapshot: InboxSaleSnapshot = {
  idStore: 'store-1', pCodeRef: 'T-1', channel: 1,
  financials: {
    source: 'persisted', valid: true, currency: 'COP', breakdownVerified: true,
    exact: { payableTotal: '100000.00', discountAmount: '5000.00' },
    tax: { exact: { includedTotal: '1000.00', addedTotal: '0.00' } },
    calculated: { lines: [{ id: 'line-1', quantity: 2, free: false, productNet: 78000, netTotal: 84000, extras: [{ id: 'bacon', quantity: 2, net: 6000 }] }] }
  },
  settlement: { state: 'PARTIALLY_REFUNDED', refundPending: true, returnedUnits: 1 },
  refundSummary: { commercialStatus: 'PARTIALLY_REFUNDED', confirmedRefundMinor: '500000', pendingRefundMinor: '250000', cancelledRefundMinor: '0', cancelledRefundCount: 1, verified: true },
  cashRounding: { applied: true, saleTotalMinor: '1000358', collectedMinor: '1000000', roundingMinor: '-358', message: 'Redondeo de efectivo registrado' },
  client: { clientName: 'Ana', clientLastName: 'Pérez' }, table: { tableName: 'Mesa 4', section: 'Terraza' },
  shoppingCarts: [
    { shoppingCartId: 'line-1', cantProducts: 2, priceProduct: 39000, comments: 'Sin tomate', products: {
      pId: 'sold-copy-1', catalogProductId: 'catalog-1', pName: 'Hamburguesa', free: false,
      ExtProductFoodOptional: [{ opExPid: 'bread', catalogOptionalId: 'catalog-bread', OptionalProName: 'Pan', ExtProductFoodsSubOptionalAll: [{ opSubExPid: 'brioche', catalogSubOptionalId: 'catalog-brioche', OptionalSubProName: 'Brioche', check: true }, { opSubExPid: 'plain', OptionalSubProName: 'Pan blanco', check: false }] }],
      ExtProductFoodsAll: [{ exPid: 'bacon', extraName: 'Tocineta', extraPrice: 3000, quantity: 2, newExtraPrice: 6000 }]
    } },
    { shoppingCartId: 'line-2', cantProducts: 1, priceProduct: 16000, products: { pName: 'Limonada' } }
  ]
}

it('conserva los importes históricos exactos y distingue productos de unidades', () => {
  expect(mapInboxSummary(snapshot)).toMatchObject({ total: '100000.00', discount: '5000.00', productCount: 2, units: 3, client: 'Ana Pérez', table: 'Terraza · Mesa 4', paymentState: 'PARTIALLY_REFUNDED', confirmedRefund: '5000.00', pendingRefund: '2500.00', cancelledRefundCount: 1, returnedUnits: 1 })
})

it('usa líneas verificadas por identidad y cantidad, y conserva selecciones y notas', () => {
  const [first, second] = mapInboxDetail(snapshot).products
  expect(first).toMatchObject({
    id: 'line-1', productId: 'catalog-1', catalog: 'available', quantity: 2, unitPrice: '39000.00',
    productTotal: '78000.00', lineTotal: '84000.00', verified: true, note: 'Sin tomate'
  })
  expect(first.choiceGroups).toEqual([{ id: 'group-bread', label: 'Pan', catalogOptionalId: 'catalog-bread', choices: [{ id: 'brioche', label: 'Brioche', catalogId: 'catalog-brioche' }] }])
  expect(first.extras[0]).toMatchObject({ label: 'Tocineta', quantity: 2, net: '6000.00', recorded: false, catalogProductId: 'catalog-1' })
  expect(first.productId).not.toBe('sold-copy-1')
  expect(second).toMatchObject({ lineTotal: null, verified: false, catalog: 'unknown' })
  const [gone] = mapInboxDetail({ ...snapshot, shoppingCarts: [{ shoppingCartId: 'line-9', cantProducts: 1, priceProduct: 1000, products: null }] }).products
  expect(gone).toMatchObject({ catalog: 'removed', name: 'Producto registrado', unitPrice: '1000.00', productTotal: '1000.00' })
})

it('no inventa precios netos para líneas sin desglose verificable ni datos ausentes', () => {
  const [first] = mapInboxDetail({ ...snapshot, financials: { ...snapshot.financials!, breakdownVerified: false } }).products
  expect(first).toMatchObject({ lineTotal: null, verified: false, productTotal: '78000.00', financials: undefined })
  expect(first.extras[0]).toMatchObject({ net: '6000.00', recorded: true })
  expect(mapInboxSummary({})).toMatchObject({ total: null, productCount: null, units: null, client: null, orderType: null })
})

it('conserva mensaje y valores de redondeo en efectivo', () => {
  const financial = mapInboxDetail(snapshot).financial
  expect(financial?.roundingMessage).toBe('Redondeo de efectivo registrado')
  expect(financial?.rows).toEqual(expect.arrayContaining([
    expect.objectContaining({ key: 'saleTotalMinor', value: '10003.58' }),
    expect.objectContaining({ key: 'collectedMinor', value: '10000.00' }),
    expect.objectContaining({ key: 'roundingMinor', value: '-3.58', effect: 'SUBTRACT' })
  ]))
})

it('une duplicados por identidad: un id repetido en el carrito no recibe desglose', () => {
  const [one, two] = mapInboxDetail({
    ...snapshot,
    shoppingCarts: [snapshot.shoppingCarts![0], { ...snapshot.shoppingCarts![0] }]
  }).products
  expect(one).toMatchObject({ verified: false, lineTotal: null })
  expect(two).toMatchObject({ verified: false, lineTotal: null })
})

it('un impuesto de la línea se informa con su snapshot y base, sin recalcular', () => {
  const [line] = mapInboxDetail({
    ...snapshot,
    financials: { ...snapshot.financials!, calculated: { lines: [{ id: 'line-1', quantity: 2, free: false, productNet: 78000, netTotal: 84000, tax: { code: 'IVA_19', kind: 'PERCENT', rate: 19, base: 70588.24, amount: 13411.76, included: true } }] } }
  }).products
  expect(line.adjustments).toEqual([
    { key: 'tax', label: 'IVA (incluido)', value: '13411.76', effect: 'INFO', rate: 19 },
    { key: 'tax-base', label: 'Base gravable', value: '70588.24', effect: 'INFO' }
  ])
})

it('marca como corregida solo la venta que el servidor pone en la columna de corregidas', () => {
  const refunded = { ...snapshot, settlement: { state: 'FULLY_REFUNDED', refundPending: false, returnedUnits: 2 } }

  expect(mapInboxSummary({ ...refunded, boardColumnId: 'CORRECTED' })).toMatchObject({ corrected: true, paymentState: 'FULLY_REFUNDED' })
  expect(mapInboxSummary({ ...refunded, boardColumnId: 'REFUNDED' }).corrected).toBe(false)
  expect(mapInboxSummary(refunded).corrected).toBe(false)
  expect(mapInboxDetail({ ...refunded, boardColumnId: 'CORRECTED' }).summary.corrected).toBe(true)
})

it('la consulta de pedidos recientes pide la columna de la que sale la marca', () => {
  expect(INBOX_COMMERCIAL_SUMMARY.loc?.source.body).toContain('boardColumnId')
})
