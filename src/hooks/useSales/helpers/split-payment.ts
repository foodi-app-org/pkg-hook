import { formatMinor, minor } from 'exact-cart-totals'

/** Parte de la venta que se paga con otro medio; el medio elegido en la caja cobra el resto. */
export interface SplitPart { payId: string; kind: string; amountMinor: string }
export interface SplitMethod { payId: string; name: string; financialKind: string; state?: string }
export interface SplitChoice { payId: string; amount: string }
export interface SplitPayment {
  /** Medios que pueden pagar la otra parte, el efectivo primero. Vacío: esta venta no admite repartirse. */
  options: SplitMethod[]
  payId: string
  part: SplitPart | null
  /** Lo que cobra el medio elegido, en pesos exactos; null si no hay reparto. */
  main: string | null
  issue: string
}
const ZERO = BigInt(0)

/**
 * Reparte una venta entre el medio elegido y otro. El efectivo va siempre como la otra parte: así su redondeo y su
 * vuelto nunca tocan el cobro electrónico.
 * @param input Datos del cobro.
 * @param input.total Total de la venta en pesos.
 * @param input.main Medio elegido.
 * @param input.methods Medios que la caja acepta en este turno.
 * @param input.verified Medios que solo se cobran con su QR: no pueden ser la otra parte.
 * @param input.choice Medio e importe que escribió quien cobra.
 * @param input.cashUnitMinor Moneda mínima de la caja.
 * @returns Reparto vigente.
 */
export function splitPayment(input: {
  total: number; main: SplitMethod | undefined; methods: readonly SplitMethod[]; verified: readonly string[]
  choice: SplitChoice; cashUnitMinor: string | null | undefined
}): SplitPayment {
  const { total, main, methods, verified, choice, cashUnitMinor } = input
  const none: SplitPayment = { options: [], payId: '', part: null, main: null, issue: '' }
  if (!main || ['CASH', 'UNKNOWN'].includes(main.financialKind) || !(total > 0)) return none
  const options = methods
    .filter(method => method.payId !== main.payId && method.financialKind !== 'UNKNOWN' && !verified.includes(method.payId))
    .sort((a, b) => Number(b.financialKind === 'CASH') - Number(a.financialKind === 'CASH'))
  const method = options.find(option => option.payId === choice.payId) ?? options[0]
  if (!method) return none
  const idle: SplitPayment = { options, payId: method.payId, part: null, main: null, issue: '' }
  // El importe se escribió para otro medio que ya no está disponible: no se le asigna a este.
  if (!choice.amount.trim() || (choice.payId && choice.payId !== method.payId)) return idle
  let amount: bigint
  let whole: bigint
  try { amount = minor(choice.amount); whole = minor(total) } catch { return { ...idle, issue: 'Escribe un valor válido para la otra parte del pago.' } }
  if (amount === ZERO) return idle
  if (amount >= whole) return { ...idle, issue: `La parte en ${method.name} debe ser menor que el total. Para cobrar todo así, elige ${method.name} como medio de pago.` }
  if (method.financialKind === 'CASH') {
    const unit = /^\d+$/.test(cashUnitMinor ?? '') ? BigInt(cashUnitMinor!) : ZERO
    if (unit > ZERO && amount % unit !== ZERO) return { ...idle, issue: `La parte en efectivo debe poder pagarse con monedas de $${formatMinor(unit).replace(/\.00$/, '')}.` }
  }
  return { ...idle, part: { payId: method.payId, kind: method.financialKind, amountMinor: amount.toString() }, main: formatMinor(whole - amount) }
}
