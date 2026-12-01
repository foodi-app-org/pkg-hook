import { minor, moneyNumber } from 'exact-cart-totals'

import type { FinancialKind, FinancialMethod } from '../../useCashManagement/types'

const KINDS: readonly FinancialKind[] = ['CASH', 'CARD', 'BANK_TRANSFER', 'DIGITAL_WALLET', 'OTHER', 'UNKNOWN']
export type PaymentChoice = { id: string; name: string; icon: string }


export function resolveFinancialMethod(methods: readonly FinancialMethod[] | null | undefined, selectedId: unknown) {
  // The catalog can be null when the role cannot read it (or before it loads).
  methods = Array.isArray(methods) ? methods : []
  const id = typeof selectedId === 'string' ? selectedId : ''
  if (!id) return { kind: undefined, issue: 'Selecciona un medio de pago.' }
  const matches = methods.filter(m => m.payId === id)
  if (matches.length !== 1) return { kind: undefined, issue: 'El medio seleccionado no aparece en el catálogo financiero vigente. Actualiza los medios de pago.' }
  const method = matches[0]
  if (method.state !== 'active') return { kind: undefined, issue: 'El medio de pago seleccionado no está activo. Selecciona otro.' }
  if (!KINDS.includes(method.financialKind) || method.financialKind === 'UNKNOWN') return { kind: undefined, issue: 'Clasifica este medio de pago en Finanzas → Medios de pago.' }
  return { kind: method.financialKind, issue: '' }
}
/**
 *
 * @param legacy
 * @param financial
 * @param controlled
 */
export function paymentChoices(legacy: readonly {payId?: string | null;name?: string | null;icon?: string | null}[] | null | undefined, financial: readonly FinancialMethod[] | null | undefined, controlled: boolean): PaymentChoice[] {
  legacy = Array.isArray(legacy) ? legacy : []
  financial = Array.isArray(financial) ? financial : []
  if (!controlled) return legacy.filter(m => Boolean(m.payId)).map(m => ({id:m.payId!, name:m.name ?? '', icon:m.icon ?? ''}))
  // Legacy catalog is only decoration. Never determines payment validity.
  return financial.filter(m=>m.state==='active').map(m=>({id:m.payId,name:m.name,icon:legacy.find(x=>x.payId===m.payId)?.icon || 'IconSales'}))
}
/**
 *
 * @param merchandise
 * @param delivery
 * @param checkout
 * @param checkout.subtotal
 * @param checkout.delivery
 * @param checkout.total
 * @param checkout.tip propina incluida en el total
 * @param quote
 * @param tip propina voluntaria (fuera de la base)
 */
export function verifyCheckoutAmounts(merchandise: unknown, delivery: unknown, checkout: {subtotal:unknown;delivery:unknown;total:unknown;tip?:unknown}, quote?: {merchandiseNet:string;posCharge:string;checkoutTotal:string}|null, tip: unknown = 0): string {
  try {
    // Propina fuera de la base: checkoutTotal = neto + domicilio + propina (computeSaleSettlement).
    const net=minor(merchandise), fee=minor(delivery), gratuity=minor(tip), total=net+fee+gratuity
    // Guard the GraphQL Float compatibility boundary, too.
    moneyNumber(total)
    if (minor(checkout.subtotal)!==net || minor(checkout.delivery)!==fee || minor(checkout.tip??0)!==gratuity || minor(checkout.total)!==total) return 'Los importes del cobro no coinciden con la mercancía y el domicilio. Actualiza antes de cobrar.'
    if (quote && (minor(quote.merchandiseNet)!==net || minor(quote.posCharge)!==fee || minor(quote.checkoutTotal)!==total)) return 'La cotización financiera no coincide con el total POS. Actualiza el domicilio.'
    return ''
  } catch { return 'Importes financieros inválidos. Revisa el carrito.' }
}
/**
 *
 * @param input
 * @param input.enabled
 * @param input.known
 * @param input.locked
 * @param input.issue
 * @param input.amountIssue
 * @param input.baseReady
 * @param input.baseMessage
 * @param input.confirmed
 * @param input.zero
 * @param input.referenceIssue PAY-5: falta la referencia de autorización (tarjeta/transferencia); bloquea como cualquier motivo.
 */
export function paymentGate(input: {enabled:boolean;known:boolean;locked:boolean;issue:string;amountIssue:string;baseReady:boolean;baseMessage:string;confirmed:boolean;zero:boolean;referenceIssue?:string}) {
  const reason=input.issue || input.amountIssue || input.referenceIssue || (!input.baseReady ? input.baseMessage || 'Revisa los datos del pago.' : '') || (input.enabled && !input.known ? 'Consultando la sesión de caja…' : '') || (input.locked ? 'Hay una operación pendiente.' : '')
  const ready=input.enabled&&input.known&&!input.locked&&!reason
  const confirmed=ready&&input.confirmed
  return {ready,confirmed,reason,canSubmit:!reason&&(!input.enabled||confirmed),message:reason||(input.enabled&&!confirmed?(input.zero?'Confirma la venta sin cobro.':'Confirma que recibiste el pago.'):'')}
}

/** PAY-5: mensaje cuando el medio exige referencia de autorización y no se ingresó. */
export const AUTHORIZATION_REFERENCE_REQUIRED = 'Ingresa la referencia de autorización del datáfono o de la transferencia'
/**
 * PAY-5: motivo de bloqueo por referencia faltante ('' si no aplica). Misma regla que buildPaymentAttempt:
 * solo con caja controlada, medio CARD/BANK_TRANSFER e importe mayor que 0.
 * @param input datos del cobro.
 * @param input.required el medio configurado exige referencia (caja controlada + CARD/BANK_TRANSFER).
 * @param input.reference referencia escrita por el cajero.
 * @param input.total total a cobrar.
 * @returns mensaje o ''.
 */
export function authorizationReferenceIssue (input: { required: boolean; reference: string; total: number }): string {
  return input.required && input.total > 0 && !input.reference.trim() ? AUTHORIZATION_REFERENCE_REQUIRED : ''
}
