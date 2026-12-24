import { computeSaleSettlement } from 'exact-cart-totals'

import type { DeliveryDraft, DeliveryInput, DeliveryMethod, DeliveryQuote, DeliveryTotals } from './types'
const LIMIT = 9007199254740991n
/**
 * Convierte un importe decimal en centavos exactos.
 * @param value Importe con máximo dos decimales.
 * @returns Importe en centavos.
 */
export function cents(value: string): bigint {
  if (!/^(0|[1-9]\d{0,13})(\.\d{1,2})?$/.test(value)) throw new Error('Importe inválido: máximo dos decimales')
  const [whole, fraction = ''] = value.split('.')
  const result = BigInt(whole)*100n + BigInt(fraction.padEnd(2,'0'))
  if (result > LIMIT) throw new Error('Importe fuera del rango exacto')
  return result
}
/**
 * Convierte centavos en un importe decimal.
 * @param value Importe en centavos.
 * @returns Importe con dos decimales.
 */
export function decimal(value: bigint): string {
  if (value < 0n || value > LIMIT) throw new Error('Importe fuera del rango exacto')
  return `${value/100n}.${String(value%100n).padStart(2,'0')}`
}
/**
 * Convierte un importe en número y rechaza la pérdida de precisión.
 * @param value Importe decimal.
 * @returns Importe como número.
 */
export function numberMoney(value: string): number {
  const n = Number(cents(value))/100
  if (cents(String(n)) !== cents(value)) throw new Error('Importe no representable por el contrato Float')
  return n
}
/**
 * Normaliza el importe escrito; admite coma decimal.
 * @param value Texto ingresado.
 * @returns Importe con dos decimales.
 */
export function formatDraftMoney(value: string): string { return decimal(cents(value.trim().replace(',', '.'))) }
export const blankDraft = (): DeliveryDraft => ({methodId:'',customerFee:'',providerCost:'',providerName:'',providerRef:''})
/**
 * Borrador inicial para un método de domicilio.
 * @param method Método elegido.
 * @returns Borrador con la tarifa predeterminada.
 */
export function draftFor(method: DeliveryMethod): DeliveryDraft { return {...blankDraft(),methodId:method.id,customerFee:method.defaultFee ?? ''} }
/**
 * Borrador efectivo del checkout: sin modalidad elegida se usa «Sin domicilio» (modo NONE), también al retomar
 * una orden que no guardó domicilio. Una modalidad guardada se respeta aunque ya no exista en el catálogo:
 * cambiarla en silencio alteraría el total, así que el cajero debe confirmarla.
 * @param draft selección actual
 * @param methods catálogo de modalidades activas
 * @param requireSelection orden retomada que cobró domicilio sin modalidad guardada: no se asume NONE
 * @returns el borrador a cotizar
 */
export function resolveDeliveryDraft(draft: DeliveryDraft, methods: DeliveryMethod[], requireSelection = false): DeliveryDraft {
  if (draft.methodId || requireSelection) return draft
  const none = methods.find(m => m.mode === 'NONE')
  return none ? draftFor(none) : draft
}
export const RESTORED_DELIVERY_MESSAGE = 'Esta orden tenía domicilio: confirma la modalidad de entrega'
/**
 * Una orden pendiente guardada sin modalidad (anterior al checkout de domicilio o desde un cliente viejo) pero con
 * domicilio cobrado no puede retomarse con «Sin domicilio»: se cobraría menos. Importe en es-CO ('5.000,00') o con
 * punto decimal; uno ilegible también exige elegir (nunca se asume cero).
 * @param saved valores guardados de la orden pendiente
 * @param saved.deliveryDraft borrador de domicilio guardado, si existe
 * @param saved.valueDelivery domicilio cobrado al guardar
 * @returns true si el cajero debe confirmar la modalidad
 */
export function restoreNeedsSelection(saved: { deliveryDraft?: { methodId?: unknown } | null; valueDelivery?: unknown }): boolean {
  if (typeof saved.deliveryDraft?.methodId === 'string' && saved.deliveryDraft.methodId) return false
  const value = saved.valueDelivery
  if (value === undefined || value === null) return false
  const text = String(value).trim()
  if (!text) return false
  try {
    return cents(text.includes(',') ? text.replace(/\./g, '').replace(',', '.') : text) > 0n
  } catch {
    return true
  }
}
/** Selección de modalidad del checkout; `requireSelection` impide asumir «Sin domicilio» en una orden que lo cobraba. */
export type DeliverySelection = { draft: DeliveryDraft; requireSelection: boolean }
export type DeliverySelectionAction =
  | { type: 'select'; method: DeliveryMethod | undefined }
  | { type: 'edit'; draft: DeliveryDraft; field: Exclude<keyof DeliveryDraft, 'methodId'>; value: string }
  | { type: 'reset' }
  | { type: 'restore'; saved: DeliveryDraft | null; requireSelection: boolean }
/**
 * Transición de la selección. Elegir modalidad o reiniciar quita el requisito; editar un dato sin modalidad elegida
 * lo conserva (si no, el borrador vacío caería en «Sin domicilio» y se perdería el domicilio cobrado).
 * @param current selección vigente
 * @param action acción del cajero o de la orden retomada
 * @returns la nueva selección
 */
export function nextDeliverySelection(current: DeliverySelection, action: DeliverySelectionAction): DeliverySelection {
  switch (action.type) {
  case 'select': return { draft: action.method ? draftFor(action.method) : blankDraft(), requireSelection: false }
  case 'edit': return { draft: { ...action.draft, [action.field]: action.value }, requireSelection: current.requireSelection && !action.draft.methodId }
  case 'reset': return { draft: blankDraft(), requireSelection: false }
  default: {
    const clean = blankDraft()
    const saved = action.saved
    if (saved && typeof saved === 'object') for (const k of Object.keys(clean) as (keyof DeliveryDraft)[]) if (typeof saved[k] === 'string') clean[k] = saved[k]
    return { draft: clean, requireSelection: action.requireSelection && !clean.methodId }
  }
  }
}
/**
 * Mensaje cuando no hay modalidad cotizable.
 * @param requireSelection la orden retomada cobraba domicilio sin modalidad guardada
 * @returns el aviso que bloquea el cobro
 */
export const missingMethodMessage = (requireSelection: boolean) => requireSelection ? RESTORED_DELIVERY_MESSAGE : 'Selecciona una modalidad de entrega'
/**
 * Domicilio a guardar al devolver la orden a espera. Mientras falte confirmar la modalidad no hay cotización
 * (posCharge 0): se conserva el importe guardado para que al retomarla siga exigiendo elegir.
 * @param root0 estado del checkout
 * @param root0.requireSelection modalidad pendiente de confirmar
 * @param root0.posCharge cargo cotizado
 * @param root0.savedValue domicilio con que se retomó la orden
 * @returns el valor en formato es-CO
 */
export function pendingDeliveryValue({ requireSelection, posCharge, savedValue }: { requireSelection: boolean; posCharge: number; savedValue: unknown }): string {
  if (requireSelection) return savedValue === undefined || savedValue === null ? '' : String(savedValue)
  return String(posCharge).replace('.', ',')
}
export const merchantPaysCost = (mode: DeliveryMethod['mode']) => ['MERCHANT','MERCHANT_EXTERNAL','MERCHANT_SUBSIDIZED','MERCHANT_SUBSIDIZED_EXTERNAL'].includes(mode)
/**
 * Valida el borrador y arma los datos de la cotización.
 * @param method Método elegido.
 * @param draft Borrador del domicilio.
 * @returns Datos para el servidor.
 */
export function makeInput(method: DeliveryMethod, draft: DeliveryDraft): DeliveryInput {
  if (!method.active || method.id !== draft.methodId) throw new Error('Selecciona una modalidad activa')
  const input: DeliveryInput = {methodId:method.id,expectedRevision:method.revision}
  if (method.allowFeeOverride) {
    if (!draft.customerFee.trim()) throw new Error('Indica el valor del domicilio')
    input.customerFee = formatDraftMoney(draft.customerFee)
    if (cents(input.customerFee) === 0n) throw new Error('La tarifa debe ser positiva')
  }
  if (merchantPaysCost(method.mode) && draft.providerCost.trim()) input.providerCost = formatDraftMoney(draft.providerCost)
  if (method.providerType === 'THIRD_PARTY') {
    if (!draft.providerName.trim()) throw new Error('Identifica al domiciliario o empresa externa')
    if (draft.providerName.trim().length > 100 || draft.providerRef.trim().length > 100) throw new Error('Proveedor o referencia demasiado extensos')
    input.providerName = draft.providerName.trim()
    if (draft.providerRef.trim()) input.providerRef = draft.providerRef.trim()
  }
  return input
}
/**
 * Totales del cobro con domicilio y propina.
 * @param net Mercancía neta.
 * @param q Cotización del domicilio.
 * @param tip Propina voluntaria.
 * @returns Totales del cobro.
 */
export function checkoutTotals(net: string, q: DeliveryQuote, tip='0.00'): DeliveryTotals {
  const result = computeSaleSettlement({ merchandiseNet: net, deliveryTerms: q, tip })
  return { merchandiseNet:result.merchandiseNet, posCharge:result.posCharge, checkoutTotal:result.checkoutTotal,
    customerTotal:result.customerTotal!, merchantRevenue:result.merchantRevenue!, externalCharge:result.externalCharge!,
    thirdPartyPayable:result.thirdPartyPayable!, merchantCost:result.merchantCost }
}

/**
 * Restore data only, never a quote. Unknown/malformed snapshots require reselection.
 * @param value Borrador guardado, sin validar.
 * @returns Borrador válido o `null`.
 */
export function readDeliveryDraft(value: unknown): DeliveryDraft|null {
  if (!value || typeof value!=='object') return null
  const source=value as Record<string,unknown>, clean=blankDraft()
  for (const key of Object.keys(clean) as (keyof DeliveryDraft)[]) {
    if (typeof source[key]!=='string'||source[key].length>120) return null
    clean[key]=source[key]
  }
  return clean
}
