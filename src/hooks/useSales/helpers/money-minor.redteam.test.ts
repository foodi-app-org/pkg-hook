/**
 * Red team 01 (matemática financiera): diferencial hook ↔ motor ↔ oráculo BigInt propio.
 * Reproducible: semilla mulberry32. `test.failing` = hallazgo REPRODUCIDO (pasa mientras el defecto exista).
 * Correr: npx jest --runInBand src/hooks/useSales/helpers/money-minor.redteam.test.ts
 */
import { computeCartTotals, minor, productMinor } from 'exact-cart-totals'

import { exactLineAmount } from '../../useCart/useCart/helpers'

import { cartLinesTotal, moneyCents, multiplyMoneyCents, percentMoneyCents, settledMoneyCents, sumMoneyCents } from './money-minor.utils'

const SEEDS = Number(process.env.RT_SEEDS ?? 10000)

/**
 * PRNG mulberry32 con semilla.
 * @param seed semilla.
 * @returns generador.
 */
function rng (seed: number) {
  let a = (seed ^ 0x9e3779b9) >>> 0
  const next = (): number => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
  const int = (lo: number, hi: number): number => lo + Math.floor(next() * (hi - lo + 1))
  return { int, pick: <T>(xs: readonly T[]): T => xs[int(0, xs.length - 1)], chance: (p: number) => next() < p }
}
/**
 * Oráculo: centavos BigInt → texto canónico, sin pasar por el motor.
 * @param c centavos.
 * @returns decimal canónico.
 */
const fmt = (c: bigint): string => { const s = c.toString().padStart(3, '0'); return `${s.slice(0, -2)}.${s.slice(-2)}` }
const halfUp = (num: bigint, den: bigint): bigint => { const q = num / den; const r = num - q * den; return r + r >= den ? q + BigInt(1) : q }

describe('RT-01 diferencial hook ↔ motor ↔ oráculo', () => {
  test(`${SEEDS} carritos: exactLineAmount, cartLinesTotal, multiplyMoneyCents y motor coinciden con el oráculo`, () => {
    for (let seed = 0; seed < SEEDS; seed++) {
      const r = rng(seed)
      const lines = Array.from({ length: r.int(1, 8) }, (_, i) => {
        const priceC = BigInt(r.pick([r.int(0, 99), r.int(100, 99_999), r.int(100_000, 999_999_999)]))
        const qty = r.chance(0.1) ? r.int(100, 5000) : r.int(1, 9)
        const extras = Array.from({ length: r.int(0, 3) }, (_, j) => ({ id: `e${j}`, priceC: BigInt(r.int(0, 500_000)), qty: r.int(1, 4) }))
        return { id: `L${i}`, priceC, qty, extras }
      })
      const want = lines.reduce((acc, l) => acc + l.priceC * BigInt(l.qty) + l.extras.reduce((a, e) => a + e.priceC * BigInt(e.qty), BigInt(0)), BigInt(0))
      // Lo que construye useCart: ProPrice = exactLineAmount(precio, q); newExtraPrice = exactLineAmount(extra, q)
      const hookLines = lines.map(l => {
        const pro = exactLineAmount(fmt(l.priceC), l.qty)
        expect(pro).not.toBeNull()
        expect(BigInt(Math.round(pro! * 100))).toBe(l.priceC * BigInt(l.qty)) // number exacto de 2 decimales
        expect(multiplyMoneyCents(fmt(l.priceC), l.qty)).toBe(Number(l.priceC * BigInt(l.qty)))
        const dataExtra = l.extras.map(e => ({ extraName: e.id, newExtraPrice: exactLineAmount(fmt(e.priceC), e.qty) }))
        const totalExtra = (sumMoneyCents(dataExtra.map(e => e.newExtraPrice)) ?? NaN) / 100
        return { pId: l.id, ProPrice: pro, totalExtra, dataExtra }
      })
      const hook = cartLinesTotal(hookLines)
      expect(hook.issue).toBe('')
      expect(minor(hook.total)).toBe(want)
      const engine = computeCartTotals(lines.map(l => ({ shoppingCartId: l.id, priceProduct: fmt(l.priceC), cantProducts: l.qty, dataExtra: l.extras.map(e => ({ exPid: e.id, quantity: e.qty, extraPrice: fmt(e.priceC) })) })), { pricingMode: 'pos' })
      expect(minor(engine.exact.subtotal)).toBe(want)
      expect(minor(engine.subtotal)).toBe(want)
    }
  })

  test('round trip string ↔ centavos ↔ number en moneyCents/settledMoneyCents (100.000 valores)', () => {
    const r = rng(77)
    for (let i = 0; i < 100_000; i++) {
      const c = BigInt(r.pick([r.int(0, 999), r.int(0, 2 ** 31), r.int(0, 2 ** 31) * 100_000 + r.int(0, 99_999)]))
      if (c > BigInt(Number.MAX_SAFE_INTEGER)) continue
      const s = fmt(c)
      expect(moneyCents(s)).toBe(Number(c))
      expect(settledMoneyCents(s)).toBe(Number(c))
      expect(settledMoneyCents(Number(s))).toBe(Number(c))
      expect(productMinor(s, 1, 'reject', 'x')).toBe(c)
    }
  })

  test('percentMoneyCents = oráculo half-up (10.000 combinaciones)', () => {
    const r = rng(99)
    for (let i = 0; i < 10_000; i++) {
      const cents = r.int(0, 1_000_000_000), scaled = r.int(0, 1_000_000) // % × 10^4
      const pct = `${Math.floor(scaled / 10_000)}.${String(scaled % 10_000).padStart(4, '0')}`
      expect(percentMoneyCents(cents, pct)).toBe(Number(halfUp(BigInt(cents) * BigInt(scaled), BigInt(1_000_000))))
    }
  })

  test('entradas inválidas → null, nunca 0', () => {
    for (const v of [NaN, Infinity, -Infinity, '', ' ', '1,000', '-1', -1, '0x10', '1e400', true, {}, [], 'abc', '+5', '.5']) {
      expect(moneyCents(v)).toBeNull()
      expect(exactLineAmount(v, 1)).toBeNull()
    }
    for (const q of [NaN, Infinity, 1.5, -1]) expect(exactLineAmount('10', q)).toBeNull()
  })

  // ---------- Hallazgos reproducidos (test.failing: la expectativa correcta falla hoy) ----------
  test.failing('RT-01-05: cartLinesTotal con ProPrice positivo sub-centavo ("0.004") termina en total 0 sin issue', () => {
    const res = cartLinesTotal([{ pId: 'p', ProPrice: '0.004', totalExtra: 0 }])
    // esperado: bloqueo (issue ≠ '') o total > 0; obtenido: { total: 0, issue: '' }
    expect(res.issue !== '' || res.total > 0).toBe(true)
  })
  test.failing('RT-01-05b: moneyCents redondea en silencio un importe float no canónico (0.1+0.2) en vez de rechazarlo', () => {
    expect(moneyCents(0.1 + 0.2)).toBeNull() // obtenido: 30
  })
  test.failing('RT-01-03: percentMoneyCents acepta un porcentaje > 100 que Number() redondea a 100', () => {
    expect(percentMoneyCents(10_000, '100.00000000000000001')).toBeNull() // obtenido: 10000
  })
})
