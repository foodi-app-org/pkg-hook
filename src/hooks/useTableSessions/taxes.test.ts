import { expect } from '@jest/globals'

import { tableSessionTaxes, type TableSessionTaxItem } from './taxes'

const CATALOG = [
  { code: 'IVA_19', label: 'IVA 19%', family: 'IVA', kind: 'PERCENT', rate: 19 },
  { code: 'INC_8', label: 'Impoconsumo 8%', family: 'INC', kind: 'PERCENT', rate: 8 },
  { code: 'NO_GRAVADO', label: 'No gravado', family: 'NONE', kind: 'PERCENT', rate: 0 }
]
const ON = { taxEnabled: true, regime: 'RESPONSABLE_IVA', defaultTaxCode: null, pricesIncludeTax: true }
const item = (itemId: string, lineTotal: string, product: TableSessionTaxItem['product'], status: 'ACTIVE' | 'VOID' = 'ACTIVE'): TableSessionTaxItem =>
  ({ itemId, quantity: 1, lineTotal, status, product })

describe('tableSessionTaxes', () => {
  it('IVA incluido: 11.900 → base 10.000 / impuesto 1.900, no cambia el cobro', () => {
    const r = tableSessionTaxes([item('a', '11900.00', { taxCode: 'IVA_19', priceIncludesTax: true })], ON, CATALOG, '11900.00')
    expect(r.lines.a).toEqual({ code: 'IVA_19', label: 'IVA 19%', rate: 19, included: true, base: 10000, amount: 1900 })
    expect(r.totals).toEqual({ included: 1900, added: 0, byCode: [{ code: 'IVA_19', label: 'IVA 19%', rate: 19, included: true, base: 10000, amount: 1900 }] })
    expect(r.chargeTotal).toBe(11900)
    expect(r.issue).toBe('')
  })

  it('impuesto excluido: se suma al cobro; las líneas VOID no cuentan', () => {
    const r = tableSessionTaxes([
      item('a', '10000.00', { taxCode: 'INC_8', priceIncludesTax: false }),
      item('b', '11900.00', { taxCode: 'IVA_19', priceIncludesTax: null }),
      item('v', '5000.00', { taxCode: 'INC_8', priceIncludesTax: false }, 'VOID')
    ], ON, CATALOG, '21900.00')
    expect(r.lines.a).toEqual({ code: 'INC_8', label: 'INC 8%', rate: 8, included: false, base: 10000, amount: 800 })
    expect(r.lines.b?.amount).toBe(1900)
    expect(r.lines.v).toBeUndefined()
    expect(r.totals.included).toBe(1900)
    expect(r.totals.added).toBe(800)
    expect(r.totals.byCode).toHaveLength(2)
    expect(r.chargeTotal).toBe(22700)
  })

  it('usa el default de la tienda cuando el producto no tiene código', () => {
    const r = tableSessionTaxes([item('a', '10800', { taxCode: ' ' })], { ...ON, defaultTaxCode: 'INC_8' }, CATALOG)
    expect(r.lines.a).toMatchObject({ code: 'INC_8', included: true, base: 10000, amount: 800 })
    expect(r.chargeTotal).toBeNull()
  })

  it('taxEnabled=false → todo null y el cobro no cambia', () => {
    const r = tableSessionTaxes([item('a', '11900.00', { taxCode: 'IVA_19', priceIncludesTax: false })], { ...ON, taxEnabled: false }, CATALOG, '11900.00')
    expect(r.lines).toEqual({ a: null })
    expect(r.totals).toEqual({ included: 0, added: 0, byCode: [] })
    expect(r.chargeTotal).toBe(11900)
  })

  it('NO_RESPONSABLE_IVA: el IVA pasa a NO_GRAVADO sin impuesto; el INC se mantiene', () => {
    const r = tableSessionTaxes([
      item('a', '11900.00', { taxCode: 'IVA_19', priceIncludesTax: false }),
      item('b', '10000.00', { taxCode: 'INC_8', priceIncludesTax: false })
    ], { ...ON, regime: 'NO_RESPONSABLE_IVA' }, CATALOG, '21900.00')
    expect(r.lines.a).toEqual({ code: 'NO_GRAVADO', label: 'No gravado', rate: 0, included: false, base: 11900, amount: 0 })
    expect(r.lines.b?.amount).toBe(800)
    expect(r.totals.byCode.map(row => row.code)).toEqual(['INC_8'])
    expect(r.chargeTotal).toBe(22700)
  })

  it('H11: cantidad o importe inválidos → issue (no impuesto 0) y la cuenta no se rompe', () => {
    for (const bad of [{ quantity: '' as unknown as number }, { quantity: null as unknown as number }, { lineTotal: 'abc' }, { lineTotal: '1,000' }]) {
      const r = tableSessionTaxes([item('ok', '10800', { taxCode: 'INC_8' }), { ...item('a', '11900', { taxCode: 'IVA_19' }), ...bad }], ON, CATALOG, '22700')
      expect(r.issue).not.toBe('')
      expect(r.lines.a).toBeNull()
      expect(r.lines.ok).toMatchObject({ base: 10000, amount: 800 })
    }
  })

  it('catálogo sin cargar o código desconocido → issue y sin impuestos', () => {
    expect(tableSessionTaxes([item('a', '100', { taxCode: 'IVA_19' })], ON, []).issue).toMatch(/Cargando/)
    const r = tableSessionTaxes([item('a', '100', { taxCode: 'XX' })], ON, CATALOG)
    expect(r.issue).toMatch(/XX/)
    expect(r.lines.a).toBeNull()
  })
})
