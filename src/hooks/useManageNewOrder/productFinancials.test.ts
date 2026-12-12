import { buildLineFinancials, lineDiscountPercent } from './productFinancials'
import { defaultTaxLabel, mapProductLines } from './productLine'

import type { InboxCalculatedLine } from './financial'

const line = (overrides: Partial<InboxCalculatedLine> = {}): InboxCalculatedLine => ({
  id: 'l', quantity: 1, free: false, unitPrice: 36000, originalProductTotal: 36000, productGross: 36000, extrasTotal: 17000, lineSubtotal: 53000,
  discountAmount: 0, discountableSubtotal: 53000, globalDiscountAmount: 5300, commercialDiscountAmount: 5300, courtesyAmount: 0, vatAmount: 0,
  productNet: 30700, extrasNet: 17000, netTotal: 47700, extras: [], ...overrides
})
const build = (l: InboxCalculatedLine, courtesy = false) => buildLineFinancials({ line: l, quantity: 1, courtesy, extras: [], taxLabel: defaultTaxLabel })
const rows = (result: ReturnType<typeof build>, id: string) => result.groups.find(group => group.id === id)?.rows ?? []

it('explica el total solo cuando los importes registrados lo reconcilian', () => {
  const result = build(line())
  expect(result.calculation?.steps.map(step => [step.operator, step.value])).toEqual([['', '53000.00'], ['−', '5300.00'], ['=', '47700.00']])
  expect(result.unreconciled).toBeUndefined()
  expect(result.groups.map(group => group.id)).toEqual(['original', 'discounts', 'consolidation'])
})

it('un impuesto adicional se suma y se explica; uno incluido no se suma otra vez', () => {
  const added = build(line({ globalDiscountAmount: 0, commercialDiscountAmount: 0, netTotal: 62070, vatAmount: 9070, tax: { code: 'IVA_19', kind: 'PERCENT', rate: 19, base: 47737.1, amount: 9070, included: false } }))
  expect(added.calculation?.steps.map(step => step.operator)).toEqual(['', '+', '='])
  expect(added.groups.find(group => group.id === 'taxes')?.tags).toEqual([{ label: 'Impuesto adicional', tone: 'progress' }])
  const included = build(line({ globalDiscountAmount: 0, commercialDiscountAmount: 0, netTotal: 53000, tax: { code: 'IVA_19', kind: 'PERCENT', rate: 19, base: 44537.82, amount: 8462.18, included: true } }))
  expect(included.calculation?.steps.map(step => step.operator)).toEqual(['', '='])
  expect(included.groups.find(group => group.id === 'taxes')?.tags).toEqual([{ label: 'Impuesto incluido', tone: 'success' }])
})

it('distingue exento de impuesto en cero y de ausencia de información fiscal', () => {
  const exempt = build(line({ commercialDiscountAmount: 0, globalDiscountAmount: 0, netTotal: 53000, tax: { code: 'IVA_EXENTO', kind: 'PERCENT', rate: 0, base: 53000, amount: 0, included: false } }))
  const taxes = exempt.groups.find(group => group.id === 'taxes')
  expect(taxes?.tags).toEqual([{ label: 'Exento', tone: 'success' }])
  expect(taxes?.rows.find(row => row.key === 'tax-amount')).toMatchObject({ value: '0.00', alwaysVisible: true })
  expect(build(line()).groups.some(group => group.id === 'taxes')).toBe(false)
})

it('el impuesto por unidad de una cortesía lo asume el comercio y no entra al total', () => {
  const result = build(line({ free: true, productGross: 0, lineSubtotal: 17000, extrasTotal: 17000, commercialDiscountAmount: 0, globalDiscountAmount: 0, courtesyAmount: 36000, netTotal: 17000, tax: { code: 'INC_BOLSA', kind: 'PER_UNIT', rate: 50, base: 17000, amount: 50, included: false } }), true)
  const taxes = result.groups.find(group => group.id === 'taxes')
  expect(taxes?.rows.find(row => row.key === 'tax-amount')).toMatchObject({ effect: 'INFO' })
  expect(result.calculation?.steps.map(step => step.operator)).toEqual(['', '='])
  expect(result.groups.find(group => group.id === 'discounts')?.tags).toContainEqual({ label: 'Cortesía', tone: 'submitted' })
})

it('marca como por revisar lo que no suma, sin inventar una composición', () => {
  const result = build(line({ netTotal: 47000 }))
  expect(result.calculation).toBeUndefined()
  expect(result.unreconciled).toBe(true)
})

it('una línea legada con IVA registrado y sin snapshot no se explica ni se marca', () => {
  const result = build(line({ vatAmount: 9000, netTotal: 56000 }))
  expect(result.calculation).toBeUndefined()
  expect(result.unreconciled).toBeUndefined()
  expect(rows(result, 'taxes')).toEqual([expect.objectContaining({ key: 'vatAmount', value: '9000.00' })])
})

it('separa descuento propio, global y comercial, y no confunde cero con ausente', () => {
  const result = build(line({ discountAmount: 1000, globalDiscountAmount: 4300, commercialDiscountAmount: 5300 }))
  const discounts = rows(result, 'discounts')
  expect(discounts.map(row => [row.key, row.value])).toEqual(expect.arrayContaining([['discountAmount', '1000.00'], ['globalDiscountAmount', '4300.00'], ['commercialDiscountAmount', '5300.00'], ['courtesyAmount', '0.00']]))
  const sparse = build({ id: 'x', quantity: 1, free: false, netTotal: 100 } as InboxCalculatedLine)
  expect(rows(sparse, 'discounts')).toEqual([])
  expect(sparse.groups.find(group => group.id === 'discounts')?.tags).toEqual([])
})

it('los complementos verificados llevan sus importes propios a un nivel inferior', () => {
  const result = buildLineFinancials({
    line: line(), quantity: 1, courtesy: false, taxLabel: defaultTaxLabel,
    extras: [{ id: 'e', label: 'Queso', quantity: 2, unitPrice: '8500.00', net: '17000.00', verified: { id: 'e', quantity: 2, gross: 17000, discountAmount: 0, net: 17000 } }]
  })
  const extras = rows(result, 'extras')
  expect(extras[0]).toMatchObject({ label: '2× Queso', value: '17000.00', emphasis: 'strong' })
  expect(extras.slice(1).every(row => row.level === 1)).toBe(true)
})

it('suma el impuesto adicional de un complemento aunque no se haya emparejado', () => {
  const extraTax = { code: 'IVA_19', kind: 'PERCENT', rate: 19, base: 17000, amount: 3230, included: false }
  const result = buildLineFinancials({
    line: line({ netTotal: 50930, extras: [{ id: 'e', quantity: 2, gross: 17000, discountAmount: 0, net: 17000, tax: extraTax }] }),
    quantity: 1, courtesy: false, taxLabel: defaultTaxLabel,
    extras: [{ id: 'e-0', label: 'Queso', quantity: 3, unitPrice: '8500.00', net: '17000.00' }]
  })
  expect(result.calculation?.steps.map(step => [step.operator, step.value])).toEqual([['', '53000.00'], ['−', '5300.00'], ['+', '3230.00'], ['=', '50930.00']])
  expect(result.unreconciled).toBeUndefined()
  expect(rows(result, 'extras').some(row => row.key.includes('-tax-'))).toBe(false)
})

it('el porcentaje de descuento se calcula sobre el subtotal bruto de la línea, acotado a 100', () => {
  const mixed = line({ productGross: 15000, extrasTotal: 0, lineSubtotal: 15000, discountAmount: 1500, discountableSubtotal: 13500, globalDiscountAmount: 1350, commercialDiscountAmount: 2850, productNet: 12150, extrasNet: 0, netTotal: 12150 })
  expect(lineDiscountPercent(mixed)).toBe(19)
  expect(rows(build(mixed), 'discounts').find(row => row.key === 'discountPercent')?.value).toBe('19')
  const [product] = mapProductLines([{ shoppingCartId: 'l', cantProducts: 1, products: { pName: 'P' } }], { verifiedLines: [mixed] })
  expect(product.adjustments.find(item => item.key === 'commercialDiscountAmount')?.percent).toBe(19)
  expect(lineDiscountPercent(line({ lineSubtotal: 1000, commercialDiscountAmount: 1500 }))).toBe(100)
  expect(lineDiscountPercent(line({ lineSubtotal: undefined }))).toBeNull()
  expect(lineDiscountPercent(line({ lineSubtotal: 0 }))).toBeNull()
  expect(rows(build(line({ lineSubtotal: undefined })), 'discounts').some(row => row.key === 'discountPercent')).toBe(false)
})

it('el impuesto asumido por el comercio se informa como tal aunque venga incluido, y no entra al total', () => {
  const bag = { code: 'INC_BOLSA', kind: 'PER_UNIT', rate: 50, base: 0, amount: 50, included: true, borneByMerchant: true }
  const courtesy = line({ free: true, productGross: 0, extrasTotal: 0, lineSubtotal: 0, discountableSubtotal: 0, globalDiscountAmount: 0, commercialDiscountAmount: 0, courtesyAmount: 36000, productNet: 0, extrasNet: 0, netTotal: 0, tax: bag })
  const taxes = build(courtesy, true).groups.find(group => group.id === 'taxes')
  expect(taxes?.tags).toEqual([{ label: 'Asumido por el comercio', tone: 'review' }])
  expect(taxes?.rows.find(row => row.key === 'tax-amount')).toMatchObject({ effect: 'INFO', label: 'Impuesto causado, asumido por el comercio' })
  const [product] = mapProductLines([{ shoppingCartId: 'l', cantProducts: 1, free: true, products: { pName: 'P' } }], { verifiedLines: [courtesy] })
  expect(product.adjustments.find(item => item.key === 'tax')).toMatchObject({ effect: 'INFO', label: 'Imp. bolsa (asumido por el comercio)' })
  // The explicit flag is honoured even without the courtesy inference, and is not added to the total.
  const flagged = build(line({ globalDiscountAmount: 0, commercialDiscountAmount: 0, netTotal: 53000, tax: { ...bag, included: false } }))
  expect(flagged.calculation?.steps.map(step => step.operator)).toEqual(['', '='])
  expect(flagged.groups.find(group => group.id === 'taxes')?.rows.find(row => row.key === 'tax-amount')).toMatchObject({ effect: 'INFO' })
  const [excluded] = mapProductLines([{ shoppingCartId: 'l', cantProducts: 1, free: true, products: { pName: 'P' } }], { verifiedLines: [{ ...courtesy, tax: { ...bag, included: false, borneByMerchant: undefined } }] })
  expect(excluded.adjustments.find(item => item.key === 'tax')).toMatchObject({ effect: 'INFO' })
})

it('un impuesto adicional mal formado no compone ni marca la línea por revisar', () => {
  const malformed = build(line({ globalDiscountAmount: 0, commercialDiscountAmount: 0, netTotal: 62070, tax: { code: 'IVA_19', kind: 'PERCENT', rate: 19, base: 47737.1, amount: -9070, included: false } }))
  expect(malformed.calculation).toBeUndefined()
  expect(malformed.unreconciled).toBeUndefined()
  const extra = build(line({ netTotal: 50930, extras: [{ id: 'e', quantity: 2, gross: 17000, discountAmount: 0, net: 17000, tax: { code: 'IVA_19', kind: 'PERCENT', rate: 19, base: 17000, amount: 3230.001, included: false } }] }))
  expect(extra.calculation).toBeUndefined()
  expect(extra.unreconciled).toBeUndefined()
})

describe('IVA registrado frente al impuesto cobrado de línea y complementos', () => {
  const extraTax = { code: 'IVA_19', kind: 'PERCENT', rate: 19, base: 17000, amount: 3230, included: false }
  const withExtraTax = (overrides: Partial<InboxCalculatedLine> = {}) => line({ vatAmount: 3230, netTotal: 50930, extras: [{ id: 'e', quantity: 2, gross: 17000, discountAmount: 0, net: 17000, tax: extraTax }], ...overrides })
  const map = (l: InboxCalculatedLine) => mapProductLines([{ shoppingCartId: 'l', cantProducts: 1, products: { pName: 'P' } }], { verifiedLines: [l] })[0]

  it('sin impuesto de línea, el IVA del complemento no se trata como legado', () => {
    const result = build(withExtraTax())
    expect(result.calculation?.steps.map(step => step.value)).toEqual(['53000.00', '5300.00', '3230.00', '50930.00'])
    expect(result.unreconciled).toBeUndefined()
    expect(rows(result, 'taxes').some(row => row.key === 'vatAmount')).toBe(false)
    expect(map(withExtraTax()).adjustments.some(item => item.key === 'vatAmount')).toBe(false)
  })

  it('con impuesto de línea y de complemento, no repite una fila de impuestos de la línea', () => {
    const tax = { code: 'IVA_19', kind: 'PERCENT', rate: 19, base: 30700, amount: 5833, included: false }
    const result = build(withExtraTax({ tax, vatAmount: 9063, netTotal: 56763 }))
    expect(rows(result, 'taxes').some(row => row.key === 'vatAmount')).toBe(false)
    expect(result.calculation?.steps.map(step => step.value)).toEqual(['53000.00', '5300.00', '9063.00', '56763.00'])
  })

  it('el IVA registrado que excede lo cobrado sigue siendo legado: sin composición y con la fila', () => {
    const legacy = withExtraTax({ vatAmount: 12230, netTotal: 59930 })
    const result = build(legacy)
    expect(result.calculation).toBeUndefined()
    expect(result.unreconciled).toBeUndefined()
    expect(rows(result, 'taxes')).toContainEqual(expect.objectContaining({ key: 'vatAmount', value: '12230.00' }))
    expect(map(legacy).adjustments).toContainEqual(expect.objectContaining({ key: 'vatAmount', value: '12230.00' }))
  })
})
