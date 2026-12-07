import { expect } from '@jest/globals'
import { minor, moneyNumber } from 'exact-cart-totals'

import { applyDiscountToCart, TypeDiscount } from './apply-discount-to-cart.utils'
import { auditCart } from './cart-integrity.utils'
import { exactMerchandise, exactTaxAddedMinor } from './exact-merchandise'
import { cartFiscalStatus, effectiveTaxFields, isUnclassifiedTax, isVatResponsible, resolveCartLineTax, taxContextIssue, withCartTaxes, type LineTaxProfile } from './line-tax.utils'
import { withFreshTaxFields } from './pricing-mismatch.utils'
import { saleCartBlock } from './sale-submission.utils'
import { tableSessionToCart } from './table-session-cart.utils'

const CATALOG = [
  { code: 'IVA_19', family: 'IVA', kind: 'PERCENT', rate: 19 },
  { code: 'IVA_EXCLUIDO', family: 'IVA', kind: 'PERCENT', rate: 0 },
  { code: 'INC_8', family: 'INC', kind: 'PERCENT', rate: 8 },
  { code: 'NO_GRAVADO', family: 'NONE', kind: 'PERCENT', rate: 0 },
  { code: 'INC_BOLSA', family: 'INC', kind: 'PER_UNIT', rate: null, amountPerUnit: 73 }
]
const ON: LineTaxProfile = { taxEnabled: true, regime: 'RESPONSABLE_IVA', defaultTaxCode: null, pricesIncludeTax: true }
const line = (price: number, tax: { taxCode?: string | null; priceIncludesTax?: boolean | null } = {}) =>
  ({ pId: `p-${price}`, unitPrice: price, ProPrice: price, ProQuantity: 1, free: false, dataExtra: [], ...tax })

/**
 * Lo que useSales envía como totalProductsPrice (y cobra): mercancía auditada + impuesto excluido.
 * @param state carrito.
 * @param state.PRODUCT líneas.
 * @param state.discountType tipo de descuento global.
 * @param state.discountPercent porcentaje de descuento global.
 * @param profile perfil fiscal de la tienda.
 * @returns monto enviado, totales del motor e impuestos por línea.
 */
const submitted = (state: { PRODUCT: unknown[]; discountType?: string; discountPercent?: number }, profile: LineTaxProfile | null) => {
  const audit = auditCart(state)
  const taxes = withCartTaxes(state.PRODUCT as Array<Record<string, unknown>>, profile, CATALOG)
  const exact = exactMerchandise({ ...state, PRODUCT: taxes.products }, audit)
  expect(exact.issue).toBe('')
  const added = exactTaxAddedMinor(exact.totals)
  return { sent: added > BigInt(0) ? moneyNumber(minor(audit.net) + added) : audit.net, totals: exact.totals, taxes }
}

describe('resolveCartLineTax (réplica de resolve-line-tax del back)', () => {
  it('taxEnabled=false → sin impuesto', () => {
    expect(resolveCartLineTax({ taxCode: 'IVA_19' }, { ...ON, taxEnabled: false }, CATALOG)).toBeNull()
  })
  it('hereda el default de la tienda; sin código → NO_GRAVADO (R5.09)', () => {
    expect(resolveCartLineTax({}, ON, CATALOG)).toEqual({ code: 'NO_GRAVADO', kind: 'PERCENT', rate: 0, included: true })
    expect(resolveCartLineTax({}, { ...ON, pricesIncludeTax: false }, CATALOG)).toEqual({ code: 'NO_GRAVADO', kind: 'PERCENT', rate: 0, included: false })
    // Caso 6-bis (MON-14): la línea sin categoría suma a taxBase.
    const mixed = submitted({ PRODUCT: [line(11900, { taxCode: 'IVA_19' }), line(10000)] }, ON).totals as { taxBase?: number, taxTotal?: number }
    expect([mixed.taxBase, mixed.taxTotal]).toEqual([20000, 1900])
    expect(resolveCartLineTax({}, { ...ON, defaultTaxCode: 'INC_8' }, CATALOG)).toEqual({ code: 'INC_8', kind: 'PERCENT', rate: 8, included: true })

  })
  it("taxCode '' o espacios hereda el default de la tienda (blankToNull del back)", () => {
    const store = { ...ON, defaultTaxCode: 'IVA_19', pricesIncludeTax: false }
    const iva = { code: 'IVA_19', kind: 'PERCENT', rate: 19, included: false }
    expect(resolveCartLineTax({ taxCode: '' }, store, CATALOG)).toEqual(iva)
    expect(resolveCartLineTax({ taxCode: '   ' }, store, CATALOG)).toEqual(iva)
    expect(resolveCartLineTax({ taxCode: ' INC_8 ' }, store, CATALOG)).toEqual({ code: 'INC_8', kind: 'PERCENT', rate: 8, included: false })
    expect(resolveCartLineTax({ taxCode: '' }, { ...ON, defaultTaxCode: '  ' }, CATALOG)).toEqual({ code: 'NO_GRAVADO', kind: 'PERCENT', rate: 0, included: true })
    // Precios excluidos: 10.000 + IVA 19% = 11.900 enviado (lo que exige el back).
    expect(submitted({ PRODUCT: [line(10000, { taxCode: '' })] }, store).sent).toBe(11900)
  })
  it('NO_RESPONSABLE_IVA → familia IVA pasa a NO_GRAVADO; INC no cambia', () => {
    const profile = { ...ON, regime: 'NO_RESPONSABLE_IVA' }
    expect(resolveCartLineTax({ taxCode: 'IVA_19' }, profile, CATALOG)?.code).toBe('NO_GRAVADO')
    expect(resolveCartLineTax({ taxCode: 'INC_8' }, profile, CATALOG)?.code).toBe('INC_8')
  })
  it('included = producto ?? tienda ?? true; PER_UNIT con amountPerUnit', () => {
    expect(resolveCartLineTax({ taxCode: 'IVA_19', priceIncludesTax: false }, ON, CATALOG)?.included).toBe(false)
    expect(resolveCartLineTax({ taxCode: 'IVA_19' }, { ...ON, pricesIncludeTax: false }, CATALOG)?.included).toBe(false)
    expect(resolveCartLineTax({ taxCode: 'IVA_19' }, { ...ON, pricesIncludeTax: null }, CATALOG)?.included).toBe(true)
    expect(resolveCartLineTax({ taxCode: 'INC_BOLSA' }, ON, CATALOG)).toEqual({ code: 'INC_BOLSA', kind: 'PER_UNIT', rate: 0, amountPerUnit: 73, included: true })
  })
  it('código desconocido bloquea el cobro', () => {
    expect(withCartTaxes([line(100, { taxCode: 'XX' })], ON, CATALOG).issue).toMatch('desconocida')
    expect(withCartTaxes([line(100)], ON, []).issue).toMatch('Cargando')
  })
})

describe('totales del POS vs back (sale-taxes.integration)', () => {
  it('IVA_19 incluido 11.900 → se envía 11.900 (base 10.000 / 1.900)', () => {
    const { sent, totals } = submitted({ PRODUCT: [line(11900, { taxCode: 'IVA_19' })] }, ON)
    expect(sent).toBe(11900)
    expect([totals?.taxIncluded, totals?.taxAdded]).toEqual([1900, 0])
    expect(totals?.taxSummary).toEqual([{ code: 'IVA_19', kind: 'PERCENT', rate: 19, base: 10000, tax: 1900, lines: 1 }])
  })
  it('IVA_19 excluido 10.000 → se envía 11.900', () => {
    const { sent, totals } = submitted({ PRODUCT: [line(10000, { taxCode: 'IVA_19', priceIncludesTax: false })] }, ON)
    expect(sent).toBe(11900)
    expect([totals?.exact.netTotal, totals?.taxAdded]).toEqual(['11900.00', 1900])
  })
  it('taxEnabled=false → idéntico a hoy (mismo carrito, sin impuesto)', () => {
    const PRODUCT = [line(10000, { taxCode: 'IVA_19', priceIncludesTax: false })]
    const { sent, totals, taxes } = submitted({ PRODUCT }, { ...ON, taxEnabled: false })
    expect(taxes.products).toBe(PRODUCT)
    expect(sent).toBe(10000)
    expect(totals?.taxSummary).toBeUndefined()
  })
  it('INC_8 + IVA_EXCLUIDO con descuento global 10% → 14.400 (INC 720)', () => {
    const base = { PRODUCT: [line(10800, { taxCode: 'INC_8' }), line(5200, { taxCode: 'IVA_EXCLUIDO' })], discountType: 'PERCENT', discountPercent: 0 }
    const state = applyDiscountToCart(base, { type: TypeDiscount.PERCENT, value: 10 }, () => undefined)
    const { sent, totals } = submitted(state, ON)
    expect(sent).toBe(14400)
    expect(totals?.taxSummary?.map(r => [r.code, r.base, r.tax])).toEqual([['INC_8', 9000, 720], ['IVA_EXCLUIDO', 4680, 0]])
  })
  it('línea de mesa con producto IVA_19 excluido → se envía 11.900', () => {
    const PRODUCT = tableSessionToCart([{
      pId: 'p1', productName: 'Plato', quantity: 2, unitPrice: '5000.00', status: 'ACTIVE', extras: [],
      product: { taxCode: 'IVA_19', priceIncludesTax: false }
    }])
    expect([PRODUCT[0].taxCode, PRODUCT[0].priceIncludesTax]).toEqual(['IVA_19', false])
    const { sent, totals } = submitted({ PRODUCT }, ON)
    expect(sent).toBe(11900)
    expect(totals?.taxAdded).toBe(1900)
  })
  it('mezcla excluido + incluido con descuento global 10%', () => {
    const base = { PRODUCT: [line(10000, { taxCode: 'IVA_19', priceIncludesTax: false }), line(10800, { taxCode: 'INC_8' })], discountType: 'PERCENT', discountPercent: 0 }
    const state = applyDiscountToCart(base, { type: TypeDiscount.PERCENT, value: 10 }, () => undefined)
    const { sent, totals } = submitted(state, ON)
    // Neto 9.000 + 9.720 = 18.720; IVA excluido 19% de 9.000 = 1.710 → 20.430.
    expect(sent).toBe(20430)
    expect([totals?.taxAdded, totals?.taxIncluded]).toEqual([1710, 720])
  })
})

describe('H1/H2: impuesto efectivo del back (categoría → actividad → tienda) vía taxPreview', () => {
  const IVA_EXCL: LineTaxProfile = { ...ON, defaultTaxCode: 'IVA_19', pricesIncludeTax: false }
  const IVA_INCL: LineTaxProfile = { ...ON, defaultTaxCode: 'IVA_19', pricesIncludeTax: true }
  it('categoría INC_8 con tienda IVA_19 excluido → netTotal 10.800 (lo que calcula el back)', () => {
    const p = line(10000, { effectiveTaxCode: 'INC_8', effectiveTaxIncluded: false } as never)
    expect(resolveCartLineTax(p, IVA_EXCL, CATALOG)).toEqual({ code: 'INC_8', kind: 'PERCENT', rate: 8, included: false })
    expect(submitted({ PRODUCT: [p] }, IVA_EXCL).sent).toBe(10800)
  })
  it('H2: IVA incluido con categoría INC_8 → INC 881,48 sobre 11.018,52 (igual que el back)', () => {
    const p = line(11900, { effectiveTaxCode: 'INC_8', effectiveTaxIncluded: true } as never)
    const r = submitted({ PRODUCT: [p] }, IVA_INCL)
    expect(r.sent).toBe(11900)
    const totals = r.totals as { taxBase?: number, taxTotal?: number }
    expect([totals.taxBase, totals.taxTotal]).toEqual([11018.52, 881.48])
  })
  it('producto sin código en categoría NO_GRAVADO → impuesto 0 aunque la tienda sea IVA_19', () => {
    const p = line(10000, { effectiveTaxCode: 'NO_GRAVADO', effectiveTaxIncluded: false } as never)
    const r = submitted({ PRODUCT: [p] }, IVA_EXCL)
    expect(r.sent).toBe(10000)
    expect((r.totals as { taxTotal?: number }).taxTotal).toBe(0)
  })
  it('el código propio del producto manda sobre el efectivo; sin taxPreview cae a la tienda', () => {
    expect(resolveCartLineTax({ taxCode: 'IVA_19', effectiveTaxCode: 'INC_8' }, IVA_EXCL, CATALOG)?.code).toBe('IVA_19')
    expect(resolveCartLineTax({ effectiveTaxCode: null }, IVA_EXCL, CATALOG)?.code).toBe('IVA_19')
    // included efectivo del back manda sobre el perfil cargado en el POS (p. ej. perfil desactualizado).
    expect(resolveCartLineTax({ effectiveTaxCode: 'INC_8', effectiveTaxIncluded: true }, IVA_EXCL, CATALOG)?.included).toBe(true)
    expect(resolveCartLineTax({ priceIncludesTax: false, effectiveTaxIncluded: true }, IVA_INCL, CATALOG)?.included).toBe(false)
  })
  it('addToCart y la cuenta de mesa propagan taxPreview como impuesto efectivo', () => {
    const cart = tableSessionToCart([{ itemId: 'i1', pId: 'p1', productName: 'A', quantity: 1, unitPrice: '10000.00', status: 'ACTIVE', product: { taxCode: null, priceIncludesTax: null, taxPreview: { code: 'INC_8', included: false } } }] as never)
    expect(cart[0]).toMatchObject({ effectiveTaxCode: 'INC_8', effectiveTaxIncluded: false })
    expect(submitted({ PRODUCT: cart }, IVA_EXCL).sent).toBe(10800)
  })
})

describe('D-13 isUnclassifiedTax', () => {
  it('true solo con taxPreview.source UNCLASSIFIED; el NO_GRAVADO legal no avisa', () => {
    expect(isUnclassifiedTax({ taxPreview: { source: 'UNCLASSIFIED' } })).toBe(true)
    expect(isUnclassifiedTax({ taxPreview: { source: 'PRODUCT' } })).toBe(false)
    expect(isUnclassifiedTax({ taxPreview: null })).toBe(false)
    expect(isUnclassifiedTax(null)).toBe(false)
  })
  it('effectiveTaxFields, addToCart (mesa) y el refresco de precios propagan el flag unclassifiedTax', () => {
    const unclassified = { taxPreview: { code: 'NO_GRAVADO', included: true, source: 'UNCLASSIFIED' } }
    expect(effectiveTaxFields(unclassified)).toEqual({ effectiveTaxCode: 'NO_GRAVADO', effectiveTaxIncluded: true, unclassifiedTax: true })
    expect(effectiveTaxFields({ taxPreview: { code: 'NO_GRAVADO', included: true, source: 'PRODUCT' } }).unclassifiedTax).toBe(false)
    const [line] = tableSessionToCart([{ itemId: 'i1', pId: 'p1', productName: 'A', quantity: 1, unitPrice: '10000.00', status: 'ACTIVE', product: { taxCode: null, priceIncludesTax: null, ...unclassified } }] as never)
    expect(line.unclassifiedTax).toBe(true)
    // Se clasifica como NO_GRAVADO explícito: mismo código, pero el aviso debe apagarse.
    const fresh = new Map([['p1', { ProPrice: 10000, taxPreview: { code: 'NO_GRAVADO', included: true, source: 'PRODUCT' } }]])
    const refreshed = withFreshTaxFields([line], fresh)
    expect(refreshed.products[0].unclassifiedTax).toBe(false)
  })
})

describe('C1/C6: responsable de IVA efectivo (réplica de isVatResponsible del back)', () => {
  const BAG_CATALOG = CATALOG.map(c => c.code === 'INC_BOLSA' ? { ...c, dianCode: '22' } : c)

  it('SIMPLE sin dato del back cobra IVA; declarado no responsable pasa la familia IVA a NO_GRAVADO', () => {
    expect(resolveCartLineTax({ taxCode: 'IVA_19' }, { ...ON, regime: 'REGIMEN_SIMPLE' }, BAG_CATALOG)?.code).toBe('IVA_19')
    expect(resolveCartLineTax({ taxCode: 'IVA_19' }, { ...ON, regime: 'REGIMEN_SIMPLE', vatResponsible: false }, BAG_CATALOG))
      .toEqual({ code: 'NO_GRAVADO', kind: 'PERCENT', rate: 0, included: true })
    expect(resolveCartLineTax({ taxCode: 'INC_8' }, { ...ON, regime: 'REGIMEN_SIMPLE', vatResponsible: false }, BAG_CATALOG)?.code).toBe('INC_8')
  })

  it('el valor del back gana sobre el régimen; sin valor se deriva del régimen', () => {
    expect(isVatResponsible({ regime: 'NO_RESPONSABLE_IVA' })).toBe(false)
    expect(isVatResponsible({ regime: 'REGIMEN_SIMPLE', vatResponsible: null })).toBe(true)
    expect(isVatResponsible({ regime: 'REGIMEN_SIMPLE', vatResponsible: false })).toBe(false)
    expect(isVatResponsible({ regime: null })).toBe(true)
  })

  it('la bolsa (tributo DIAN 22) solo la cobra el responsable de IVA', () => {
    expect(resolveCartLineTax({ taxCode: 'INC_BOLSA' }, ON, BAG_CATALOG)).toMatchObject({ code: 'INC_BOLSA', kind: 'PER_UNIT', amountPerUnit: 73 })
    expect(resolveCartLineTax({ taxCode: 'INC_BOLSA' }, { ...ON, regime: 'NO_RESPONSABLE_IVA' }, BAG_CATALOG)?.code).toBe('NO_GRAVADO')
    expect(resolveCartLineTax({ taxCode: 'INC_BOLSA' }, { ...ON, regime: 'REGIMEN_SIMPLE', vatResponsible: false }, BAG_CATALOG)?.code).toBe('NO_GRAVADO')
  })
})

describe('C3: bienes exentos solo para productores (réplica del back)', () => {
  const EXEMPT_CATALOG = [...CATALOG, { code: 'IVA_EXENTO', family: 'IVA', kind: 'PERCENT', rate: 0 }]

  it('sin declarar o productor: IVA_EXENTO se conserva', () => {
    expect(resolveCartLineTax({ taxCode: 'IVA_EXENTO' }, ON, EXEMPT_CATALOG)?.code).toBe('IVA_EXENTO')
    expect(resolveCartLineTax({ taxCode: 'IVA_EXENTO' }, { ...ON, exemptProducer: null }, EXEMPT_CATALOG)?.code).toBe('IVA_EXENTO')
    expect(resolveCartLineTax({ taxCode: 'IVA_EXENTO' }, { ...ON, exemptProducer: true }, EXEMPT_CATALOG)?.code).toBe('IVA_EXENTO')
  })

  it('declarado no productor: IVA_EXENTO se vende como IVA_EXCLUIDO; el resto no cambia', () => {
    const profile = { ...ON, exemptProducer: false }
    expect(resolveCartLineTax({ taxCode: 'IVA_EXENTO' }, profile, EXEMPT_CATALOG)).toEqual({ code: 'IVA_EXCLUIDO', kind: 'PERCENT', rate: 0, included: true })
    expect(resolveCartLineTax({ taxCode: 'IVA_19' }, profile, EXEMPT_CATALOG)?.code).toBe('IVA_19')
  })

  it('no responsable de IVA: gana NO_GRAVADO', () => {
    expect(resolveCartLineTax({ taxCode: 'IVA_EXENTO' }, { ...ON, regime: 'NO_RESPONSABLE_IVA', exemptProducer: false }, EXEMPT_CATALOG)?.code).toBe('NO_GRAVADO')
  })
})

describe('H9: consultas fiscales con error (falla cerrada)', () => {
  const failed = new Error('Cannot query field "vatResponsible" on type "StoreTaxProfile".')
  const ok = { profileLoading: false, categoriesCount: CATALOG.length }
  const cartBlock = (liveTaxIssue: string) => saleCartBlock({
    liveTaxIssue, exactIssue: null, auditValid: true, auditIssue: undefined,
    discountPayloadIssue: '', legacyCartIssue: '', payloadSubtotalMatches: true
  })

  it('perfil con error y sin dato: hay problema y el cobro queda bloqueado', () => {
    const issue = taxContextIssue({ profile: null, profileLoading: false, profileError: failed, categoriesCount: 0 })
    expect(issue).toBe('No se pudo consultar la configuración de impuestos. Revisa la conexión y vuelve a intentar antes de cobrar.')
    // Sin el guard, el carrito se calcularía como "tienda sin impuestos" y sin aviso.
    expect(withCartTaxes([line(1000, { taxCode: 'IVA_19' })], null, [])).toMatchObject({ issue: '', active: false })
    expect(cartBlock(issue)).toEqual({ title: 'Verifica los impuestos', backgroundColor: 'warning', description: issue })
  })

  it('perfil con error pero con dato en caché: se usa el dato', () => {
    expect(taxContextIssue({ ...ok, profile: ON, profileError: failed })).toBe('')
    expect(taxContextIssue({ ...ok, profile: { taxEnabled: false }, profileError: failed, categoriesCount: 0 })).toBe('')
    expect(cartBlock('')).toBeNull()
  })

  it('catálogo con error y sin dato (impuestos activos): bloquea con su mensaje', () => {
    expect(taxContextIssue({ profile: ON, profileLoading: false, categoriesCount: 0, categoriesError: failed }))
      .toBe('No se pudo consultar el catálogo de impuestos. Revisa la conexión y vuelve a intentar antes de cobrar.')
  })

  it('catálogo con error pero con dato en caché, o tienda sin impuestos: no bloquea', () => {
    expect(taxContextIssue({ ...ok, profile: ON, categoriesError: failed })).toBe('')
    expect(taxContextIssue({ profile: { taxEnabled: false }, profileLoading: false, categoriesCount: 0, categoriesError: failed })).toBe('')
  })

  it('caso normal sin cambios: cargando avisa; sin error ni carga no hay problema', () => {
    expect(taxContextIssue({ profile: null, profileLoading: true, categoriesCount: 0 })).toBe('Consultando la configuración de impuestos…')
    expect(taxContextIssue({ profile: null, profileLoading: true, profileError: failed, categoriesCount: 0 })).toBe('Consultando la configuración de impuestos…')
    expect(taxContextIssue({ ...ok, profile: ON })).toBe('')
    expect(taxContextIssue({ profile: null, profileLoading: false, categoriesCount: 0 })).toBe('')
  })
})

describe('cartFiscalStatus: estado fiscal para avisos del POS', () => {
  it('resume impuestos activos, responsable de IVA efectivo y productor de exentos', () => {
    expect(cartFiscalStatus(null)).toBeNull()
    expect(cartFiscalStatus(ON)).toEqual({ taxEnabled: true, vatResponsible: true, exemptProducer: null })
    expect(cartFiscalStatus({ ...ON, regime: 'REGIMEN_SIMPLE', vatResponsible: false, exemptProducer: false }))
      .toEqual({ taxEnabled: true, vatResponsible: false, exemptProducer: false })
    expect(cartFiscalStatus({ taxEnabled: false, regime: 'NO_RESPONSABLE_IVA' })).toEqual({ taxEnabled: false, vatResponsible: false, exemptProducer: null })
  })
})
