import { mapInboxDetail } from './commercial'
import { mapInboxFinancials, mapLineFinancials } from './financial'

it('incluye el resumen de pago completo de T-99790000 sin perder la propina', () => {
  const detail = mapInboxDetail({
    idStore: 'store-1', pCodeRef: 'T-99790000',
    shoppingCarts: [{ shoppingCartId: 'line-1', cantProducts: 2, priceProduct: 36000, products: { pName: 'Bandeja 3 carnes', free: false } }],
    financials: {
      source: 'persisted', valid: true, currency: 'COP', breakdownVerified: true,
      exact: { gross: '72000.00', discountAmount: '3600.00', netTotal: '68400.00', delivery: '0.00', tip: '6000.00', payableTotal: '74400.00' },
      summary: [
        { key: 'gross', name: 'Subtotal cobrable', exactValue: '72000.00', unit: 'MONEY', effect: 'TOTAL' },
        { key: 'discountAmount', name: 'Descuento comercial', exactValue: '3600.00', unit: 'MONEY', effect: 'SUBTRACT' },
        { key: 'tip', name: 'Propina', exactValue: '6000.00', unit: 'MONEY', effect: 'ADD' },
        { key: 'payableTotal', name: 'Total a pagar', exactValue: '74400.00', unit: 'MONEY', effect: 'TOTAL' }
      ],
      calculated: { globalDiscountType: 'PERCENT', globalDiscountPercent: 5, globalDiscountRequestedValue: 5,
        exact: { productGross: '72000.00', globalDiscountValue: '3600.00', tip: '6000.00', payableTotal: '74400.00' },
        lines: [{ id: 'line-1', quantity: 2, free: false, netTotal: 68400, productNet: 68400, productGross: 72000, lineSubtotal: 72000, commercialDiscountAmount: 3600, globalDiscountAmount: 3600 }]
      }
    }
  })
  expect(detail.summary.total).toBe('74400.00')
  expect(detail.products[0]).toMatchObject({ lineTotal: '68400.00', productTotal: '68400.00', choiceGroups: [], extras: [] })
  expect(detail.products[0].adjustments).toEqual([expect.objectContaining({ key: 'commercialDiscountAmount', value: '3600.00', effect: 'SUBTRACT', percent: 5 })])
  expect(detail.financial?.rows).toEqual(expect.arrayContaining([
    expect.objectContaining({ key: 'tip', value: '6000.00', effect: 'ADD' }),
    expect.objectContaining({ key: 'discountAmount', value: '3600.00', effect: 'SUBTRACT' })
  ]))
  expect(detail.financial?.calculationRows).toEqual(expect.arrayContaining([expect.objectContaining({ key: 'discount-percent', value: '5', unit: 'PERCENT' })]))
})

it('conserva cortesías, impuestos, importes cero, redondeo y advertencias del motor', () => {
  const financial = mapInboxFinancials({
    financials: {
      currency: 'COP', breakdownVerified: false, issues: ['HEADER_NET_MISMATCH'],
      exact: { payableTotal: '101.50', tip: '0.00' },
      calculated: { exact: { courtesyAmount: '300.00', extraGross: '0.00' }, taxBorneByMerchant: 5, warnings: ['COURTESY_ORIGINAL_UNKNOWN:line'] }
    },
    taxSummary: [{ taxCode: 'IVA_19', taxKind: 'PERCENT', rate: 19, base: 100, tax: 19, lineCount: 1 }],
    cashRounding: { applied: true, saleTotalMinor: '10150', collectedMinor: '10000', roundingMinor: '150' }
  })
  expect(financial?.verified).toBe(false)
  expect(financial?.rows).toEqual(expect.arrayContaining([
    expect.objectContaining({ key: 'collectedMinor', value: '100.00' }),
    expect.objectContaining({ key: 'tax-0-amount', value: '19' })
  ]))
  expect(financial?.calculationRows).toEqual(expect.arrayContaining([
    expect.objectContaining({ key: 'courtesyAmount', value: '300.00' }),
    expect.objectContaining({ key: 'extraGross', value: '0.00' }),
    expect.objectContaining({ key: 'taxBorneByMerchant', value: '5.00' })
  ]))
  expect(financial?.warnings).toHaveLength(2)
})

it('incluye todos los importes por línea y su snapshot fiscal', () => {
  const rows = mapLineFinancials({ id: 'line', quantity: 2, free: false, netTotal: 119, productGross: 100, globalDiscountAmount: 0,
    tax: { code: 'IVA_19', kind: 'PERCENT', rate: 19, base: 100, amount: 19, included: false } })
  expect(rows).toEqual(expect.arrayContaining([
    expect.objectContaining({ key: 'globalDiscountAmount', value: '0.00' }),
    expect.objectContaining({ key: 'tax-code', value: 'IVA_19', unit: 'TEXT' }),
    expect.objectContaining({ key: 'tax-amount', value: '19', effect: 'ADD' })
  ]))
})

it('el impuesto por unidad de una cortesía figura como asumido por el comercio, no como cobrado', () => {
  const bag = { code: 'INC_BOLSA', kind: 'PER_UNIT', rate: 50, base: 0, amount: 50, included: false }
  const courtesy = mapLineFinancials({ id: 'line', quantity: 1, free: true, netTotal: 0, tax: bag })
  expect(courtesy).toContainEqual(expect.objectContaining({ key: 'tax-amount', label: 'Asumido por el comercio', effect: 'INFO' }))
  const flagged = mapLineFinancials({ id: 'line', quantity: 1, free: false, netTotal: 0, tax: { ...bag, included: true, borneByMerchant: true } })
  expect(flagged).toContainEqual(expect.objectContaining({ key: 'tax-amount', label: 'Asumido por el comercio', effect: 'INFO' }))
})

it('mantiene la presentación del detalle: total final arriba y tarifas fiscales sin duplicar el impuesto agregado', () => {
  const financial = mapInboxFinancials({
    financials: {
      source: 'persisted', valid: true, currency: 'COP', breakdownVerified: true,
      exact: { netTotal: '100.00', payableTotal: '100.00' },
      tax: { exact: { includedTotal: '2.00', addedTotal: '3.00' } },
      summary: [
        { key: 'totalVat', name: 'Impuestos', exactValue: '3.00', unit: 'MONEY', effect: 'ADD' },
        { key: 'taxIncluded', name: 'Impuestos incluidos', exactValue: '2.00', unit: 'MONEY', effect: 'INFO' },
        { key: 'netTotal', name: 'Neto', exactValue: '100.00', unit: 'MONEY', effect: 'TOTAL' },
        { key: 'payableTotal', name: 'Total a pagar', exactValue: '100.00', unit: 'MONEY', effect: 'TOTAL' }
      ]
    },
    taxSummary: [{ taxCode: 'IVA_19', taxKind: 'PERCENT', rate: 19, base: 15.79, tax: 3, lineCount: 1 }]
  })
  expect(financial?.rows).toEqual(expect.arrayContaining([
    expect.objectContaining({ key: 'taxAdded', value: '3.00' }),
    expect.objectContaining({ key: 'taxIncluded', value: '2.00' }),
    expect.objectContaining({ key: 'tax-0-base', value: '15.79' })
  ]))
  expect(financial?.rows.some(row => row.key === 'netTotal' || row.key === 'totalVat')).toBe(false)
  expect(financial?.rows.some(row => row.key === 'payableTotal')).toBe(true)
})
