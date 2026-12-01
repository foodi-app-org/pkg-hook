import { moneyCents } from './money-minor.utils'

/**
 * D-12 (RT-06-02): sin `orders.approve` (ni ser dueño) no hay cortesías y el descuento global se limita a
 * StoreSettings.maxDiscountPercent. Espejo del back (sale-pricing-policy.assertDiscountAuthority), que es la autoridad.
 */
export interface DiscountPolicy {
  canApprove: boolean
  maxPercent: number
}

export const COURTESY_FORBIDDEN_MESSAGE = 'Las cortesías requieren permiso para aprobar descuentos.'
export const discountCapMessage = (maxPercent: number): string =>
  `Sin permiso para aprobar descuentos el máximo es ${maxPercent}%.`

/**
 * Mensaje si el descuento supera el tope; null si se permite. Aritmética entera en centavos:
 * PERCENT compara puntos básicos; AMOUNT compara amount·10000 > max·100·elegible.
 * @param policy permiso y tope; ausente = sin límite en el POS.
 * @param discount descuento global solicitado.
 * @param discount.type PERCENT o AMOUNT.
 * @param discount.value porcentaje o monto.
 * @param eligible subtotal descontable en unidades.
 * @returns mensaje de rechazo o null.
 */
export const discountPolicyViolation = (
  policy: DiscountPolicy | null | undefined,
  discount: { type: string; value: number },
  eligible: number
): string | null => {
  if (!policy || policy.canApprove) return null
  const value = moneyCents(discount.value)
  const cap = moneyCents(policy.maxPercent)
  if (value === null || value === 0 || cap === null) return null
  const exceeds = String(discount.type).toUpperCase() === 'AMOUNT'
    ? BigInt(value) * 10_000n > BigInt(cap) * BigInt(moneyCents(eligible) ?? 0)
    : value > cap
  return exceeds ? discountCapMessage(policy.maxPercent) : null
}
