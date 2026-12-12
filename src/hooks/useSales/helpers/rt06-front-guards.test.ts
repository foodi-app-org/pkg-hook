/**
 * RT-06 (red team, agente 06): guardas del POS que deciden el total enviado al back.
 * Oráculo: la regla de resolve-line-tax.ts del back (producto → efectivo del back → tienda → NO_GRAVADO).
 */
import { resolveCartLineTax, withCartTaxes } from './line-tax.utils'
import { cartLinesTotal } from './money-minor.utils'

const CATS = [
  { code: 'IVA_19', family: 'IVA', kind: 'PERCENT', rate: 19 },
  { code: 'IVA_5', family: 'IVA', kind: 'PERCENT', rate: 5 },
  { code: 'INC_8', family: 'INC', kind: 'PERCENT', rate: 8 },
  { code: 'NO_GRAVADO', family: 'NONE', kind: 'PERCENT', rate: 0 },
  { code: 'INC_BOLSA', family: 'INC', kind: 'PER_UNIT', amountPerUnit: 73 }
]
const ON = { taxEnabled: true, regime: null, defaultTaxCode: null, pricesIncludeTax: true }

describe('RT-06 resolveCartLineTax', () => {
  it('taxEnabled=false → null aunque el producto tenga código', () => {
    expect(resolveCartLineTax({ taxCode: 'IVA_19' }, { ...ON, taxEnabled: false }, CATS)).toBeNull()
  })
  it('precedencia: producto > effectiveTaxCode (categoría) > tienda > NO_GRAVADO', () => {
    expect(resolveCartLineTax({ taxCode: 'IVA_5', effectiveTaxCode: 'INC_8' }, { ...ON, defaultTaxCode: 'IVA_19' }, CATS)?.code).toBe('IVA_5')
    expect(resolveCartLineTax({ taxCode: '  ', effectiveTaxCode: 'INC_8' }, { ...ON, defaultTaxCode: 'IVA_19' }, CATS)?.code).toBe('INC_8')
    expect(resolveCartLineTax({ effectiveTaxCode: null }, { ...ON, defaultTaxCode: 'IVA_19' }, CATS)?.code).toBe('IVA_19')
    expect(resolveCartLineTax({}, ON, CATS)?.code).toBe('NO_GRAVADO')
  })
  it('included: producto > efectivo > tienda', () => {
    expect(resolveCartLineTax({ taxCode: 'IVA_19', priceIncludesTax: false, effectiveTaxIncluded: true }, ON, CATS)?.included).toBe(false)
    expect(resolveCartLineTax({ taxCode: 'IVA_19', effectiveTaxIncluded: false }, ON, CATS)?.included).toBe(false)
    expect(resolveCartLineTax({ taxCode: 'IVA_19' }, { ...ON, pricesIncludeTax: false }, CATS)?.included).toBe(false)
  })
  it('NO_RESPONSABLE_IVA: IVA → NO_GRAVADO, INC se conserva', () => {
    const nr = { ...ON, regime: 'NO_RESPONSABLE_IVA' }
    expect(resolveCartLineTax({ taxCode: 'IVA_19' }, nr, CATS)?.code).toBe('NO_GRAVADO')
    expect(resolveCartLineTax({ taxCode: 'INC_8' }, nr, CATS)?.code).toBe('INC_8')
  })
  it('PER_UNIT bolsa conserva amountPerUnit; código desconocido bloquea el cobro', () => {
    expect(resolveCartLineTax({ taxCode: 'INC_BOLSA' }, ON, CATS)).toMatchObject({ kind: 'PER_UNIT', amountPerUnit: 73, rate: 0 })
    expect(withCartTaxes([{ taxCode: 'IVA_99' }], ON, CATS).issue).toMatch(/IVA_99/)
  })
})

describe('RT-06 cartLinesTotal (guard NaN / null→0)', () => {
  it('ProPrice NaN, negativo o texto no monetario → total 0 CON issue (no 0 silencioso)', () => {
    for (const bad of [NaN, -1, 'abc', Infinity, '1.234,56']) {
      const r = cartLinesTotal([{ pId: 'p1', pName: 'Café', ProPrice: bad }])
      expect([bad, r.total, r.issue !== '']).toEqual([bad, 0, true])
    }
  })
  it('extra con newExtraPrice inválido bloquea con su nombre', () => {
    const r = cartLinesTotal([{ pId: 'p', ProPrice: 1000, dataExtra: [{ extraName: 'Queso', newExtraPrice: -5 }] }])
    expect(r).toEqual({ total: 0, issue: expect.stringContaining('Queso') })
  })
  it('suma exacta en centavos (0.1+0.2) y null cuenta 0 sin issue', () => {
    expect(cartLinesTotal([{ ProPrice: 0.1 }, { ProPrice: 0.2, totalExtra: null }])).toEqual({ total: 0.3, issue: '' })
  })
})
