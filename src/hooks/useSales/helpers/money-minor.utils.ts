/** Exact decimal arithmetic for the current two-decimal COP settlement contract.
 * The only quantization is HALF_UP when a monetary result must become cents.
 * No floating-point addition, subtraction, multiplication or percentage allocation.
 */
const TEN = BigInt(10)
const MAX = BigInt(Number.MAX_SAFE_INTEGER)
type Decimal = { coefficient: bigint; scale: number }
/**
 * Descompone un decimal no negativo sin usar coma flotante.
 * @param value Valor recibido.
 * @returns Coeficiente y escala, o `null` si no es válido.
 */
function decimal(value: unknown): Decimal | null {
  if (typeof value !== 'number' && typeof value !== 'string') return null
  if (typeof value === 'number' && (!Number.isFinite(value) || value < 0)) return null
  const raw = String(value).trim()
  const m = /^(\d+)(?:\.(\d+))?(?:e([+-]?\d+))?$/i.exec(raw)
  if (!m || raw.length > 100) return null
  const exponent = Number(m[3] ?? 0)
  if (!Number.isSafeInteger(exponent) || Math.abs(exponent) > 100) return null
  const fraction = m[2] ?? ''
  const scale = fraction.length - exponent
  return { coefficient: BigInt(m[1] + fraction), scale }
}
/**
 * Redondea a entero; la mitad sube.
 * @param coefficient Coeficiente del decimal.
 * @param scale Decimales que se eliminan.
 * @returns Entero redondeado.
 */
function quantize(coefficient: bigint, scale: number): bigint {
  if (scale <= 0) return coefficient * TEN ** BigInt(-scale)
  const divisor = TEN ** BigInt(scale)
  const quotient = coefficient / divisor
  return quotient + (coefficient % divisor * BigInt(2) >= divisor ? BigInt(1) : BigInt(0))
}
/**
 * Convierte centavos en número y rechaza la pérdida de precisión.
 * @param units Importe en centavos.
 * @returns Centavos o `null` si no son representables.
 */
function safeUnits(units: bigint): number | null {
  if (units < BigInt(0) || units > MAX) return null
  const numeric = Number(units)
  // Public API is still Number/GraphQL Float. Reject a lossy conversion.
  const roundTrip = decimal(numeric / 100)
  if (!roundTrip || quantize(roundTrip.coefficient, roundTrip.scale - 2) !== units) return null
  return numeric
}
export const moneyCents = (value: unknown): number | null => {
  const d = decimal(value)
  return d ? safeUnits(quantize(d.coefficient, d.scale - 2)) : null
}
export const multiplyMoneyCents = (value: unknown, quantity: unknown): number | null => {
  const a = decimal(value), b = decimal(quantity)
  return a && b ? safeUnits(quantize(a.coefficient * b.coefficient, a.scale + b.scale - 2)) : null
}
export const percentMoneyCents = (cents: number, percent: unknown): number | null => {
  const p = decimal(percent)
  if (!p || !Number.isSafeInteger(cents) || cents < 0 || Number(percent) > 100) return null
  return safeUnits(quantize(BigInt(cents) * p.coefficient, p.scale + 2))
}
export const addCents = (a: number, b: number): number | null =>
  Number.isSafeInteger(a) && a >= 0 && Number.isSafeInteger(b) && b >= 0 ? safeUnits(BigInt(a) + BigInt(b)) : null
export const centsToText = (cents: number): string => {
  if (!Number.isSafeInteger(cents) || cents < 0) return ''
  const raw = String(cents).padStart(3, '0')
  return `${raw.slice(0, -2)},${raw.slice(-2)}`
}

/**
 * Sum already monetary values once at the currency boundary.
 * @param values Importes que se suman.
 * @returns Centavos o `null` si algún importe no es válido.
 */
export function sumMoneyCents(values: readonly unknown[]): number | null {
  let sum = 0
  for (const value of values) {
    const cents = moneyCents(value)
    if (cents === null) return null
    const next = addCents(sum, cents)
    if (next === null) return null
    sum = next
  }
  return sum
}

/** A settled amount already has at most two significant decimal places.
 * Unlike moneyCents, this never quantizes an inconsistent stored amount.
 * @param value Importe liquidado.
 * @returns Centavos o `null` si no es exacto.
 */
export const settledMoneyCents = (value: unknown): number | null => {
  const d = decimal(value)
  if (!d) return null
  const shift = d.scale - 2
  if (shift <= 0) return safeUnits(d.coefficient * TEN ** BigInt(-shift))
  const divisor = TEN ** BigInt(shift)
  return d.coefficient % divisor === BigInt(0) ? safeUnits(d.coefficient / divisor) : null
}

/**
 * R9.09 (MON-3): extras ya liquidados en centavos exactos; los no numéricos se ignoran como antes.
 * @param values importes `newExtraPrice` de los extras.
 * @returns total de extras.
 */
export const settledExtrasTotal = (values: readonly unknown[]): number =>
  (sumMoneyCents(values.filter(value => settledMoneyCents(value) !== null)) ?? 0) / 100

/**
 * R9.09 (MON-3): Σ(ProPrice + totalExtra) del carrito sin checkout automático, en centavos exactos
 * (HALF_UP por importe, sin acumular float). Vacío/null cuenta 0. Un importe no monetario, negativo
 * o no finito (también en un extra de `dataExtra`) no da NaN: deja total 0 y un `issue` con el producto
 * o el extra, que bloquea el cobro.
 * @param lines líneas con `pId`, `ProPrice`, `totalExtra` y `dataExtra`.
 * @param names nombre visible por pId (el payload no lleva pName).
 * @returns total del carrito y motivo de bloqueo ('' si es válido).
 */
export const cartLinesTotal = (
  lines: readonly { pId?: unknown; pName?: unknown; ProPrice?: unknown; totalExtra?: unknown; dataExtra?: unknown }[],
  names?: ReadonlyMap<string, string>
): { total: number; issue: string } => {
  let sum = 0
  for (const line of lines) {
    // H11: un extra que `settledExtrasTotal` descartaría (negativo, >2 decimales, no numérico) sigue en el
    // payload; no se omite en silencio del total mostrado: bloquea con el nombre del extra.
    for (const extra of Array.isArray(line.dataExtra) ? line.dataExtra as { extraName?: unknown; newExtraPrice?: unknown }[] : []) {
      const value = extra?.newExtraPrice
      if (value !== null && value !== undefined && value !== '' && settledMoneyCents(value) === null) {
        return { total: 0, issue: `El precio del adicional "${String(extra.extraName ?? 'sin nombre')}" no es válido. Corrígelo o quítalo antes de cobrar.` }
      }
    }
    for (const value of [line.ProPrice, line.totalExtra]) {
      const cents = value === null || value === undefined || value === '' ? 0 : moneyCents(value)
      const next = cents === null ? null : addCents(sum, cents)
      if (next === null) {
        const name = names?.get(String(line.pId)) ?? String(line.pName ?? line.pId ?? 'un producto')
        return { total: 0, issue: `El precio de "${name}" no es válido. Corrígelo o quítalo antes de cobrar.` }
      }
      sum = next
    }
  }
  return { total: sum / 100, issue: '' }
}
