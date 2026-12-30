/**
 * Decisiones de `useSales.handleSubmit` como funciones puras, en el mismo orden que el hook las evalúa:
 * 1. `salePreflightBlock`: envío en curso, caja y domicilio (antes de calcular impuestos).
 * 2. `saleCartBlock`: impuestos vivos, carrito exacto, auditoría, descuento y subtotal del payload.
 * 3. `saleCheckoutBlock`: cobro recalculado (efectivo automático) o vuelto/domicilio manual.
 * 4. `buildSaleVariables`: variables de `registerSalesStore` / venta con caja.
 * Cada compuerta devuelve el aviso a mostrar o null; 'BUSY' bloquea sin aviso (doble envío).
 */
import type { CashCheckoutInfo } from './cash-checkout.utils'

export interface SaleSubmitNotice {
  title: string
  backgroundColor: 'warning' | 'error'
  description: string
}

const warn = (title: string, description: string): SaleSubmitNotice => ({ title, backgroundColor: 'warning', description })

export interface SalePreflightInput {
  /** Venta, registro o cobro con caja en curso, o la caja está bloqueada por un intento previo. */
  busy: boolean
  cashManaged: boolean
  cash: { known: boolean, enabled: boolean, problem: string | null | undefined, paymentConfirmed: boolean, confirmationIssue: string | null | undefined }
  /** `ready` = cotización lista con input y totales. */
  delivery: { enabled: boolean, ready: boolean, blockingMessage: string | null | undefined }
}

/**
 * Compuerta previa: doble envío, caja y domicilio.
 * @param p estado de envío, caja y domicilio
 * @returns 'BUSY', el aviso a mostrar o null
 */
export function salePreflightBlock (p: SalePreflightInput): 'BUSY' | SaleSubmitNotice | null {
  if (p.busy) return 'BUSY'
  if (p.cashManaged && (!p.cash.known || Boolean(p.cash.problem) || (p.cash.enabled && !p.cash.paymentConfirmed))) {
    return warn('Verifica la caja', p.cash.problem || p.cash.confirmationIssue || 'Consulta la sesión de caja')
  }
  if (p.delivery.enabled && !p.delivery.ready) return warn('Verifica el domicilio', p.delivery.blockingMessage ?? '')
  return null
}

export interface SaleCartInput {
  liveTaxIssue: string
  /** Problema del carrito exacto (impuestos/domicilio); null si no aplica. */
  exactIssue: string | null | undefined
  auditValid: boolean
  auditIssue: string | undefined
  discountPayloadIssue: string
  legacyCartIssue: string
  payloadSubtotalMatches: boolean
}

/**
 * Compuerta del carrito: impuestos, carrito exacto, auditoría, descuento y subtotal.
 * @param c resultados de las validaciones del carrito
 * @returns el aviso a mostrar o null
 */
export function saleCartBlock (c: SaleCartInput): SaleSubmitNotice | null {
  if (c.liveTaxIssue) return warn('Verifica los impuestos', c.liveTaxIssue)
  if (c.exactIssue) return warn('Verifica el carrito', c.exactIssue)
  if (!c.auditValid || c.discountPayloadIssue || c.legacyCartIssue || !c.payloadSubtotalMatches) {
    return warn('Verifica el cobro', c.legacyCartIssue || c.discountPayloadIssue || c.auditIssue || 'El subtotal del carrito no coincide.')
  }
  return null
}

type CheckoutFigures = Pick<CashCheckoutInfo, 'subtotal' | 'tip' | 'total' | 'payable' | 'change' | 'canSubmit' | 'message'>

export interface SaleCheckoutInput {
  automatic: boolean
  quotedIssue: string | null | undefined
  payloadSubtotalMatches: boolean
  /** Cobro que vio el cajero. */
  checkout: CheckoutFigures
  /** Cobro recalculado al enviar; solo con efectivo automático. */
  fresh: CheckoutFigures | null
  unresolvedChange: boolean
  /** Efectivo manual con error en el vuelto. */
  manualCashChangeError: boolean
  /** Domicilio manual con error en su valor. */
  deliveryValueError: boolean
}

/**
 * Compuerta del cobro: efectivo automático recalculado o vuelto/domicilio manual.
 * @param k cobro visto, cobro recalculado y errores del formulario
 * @returns el aviso a mostrar o null
 */
export function saleCheckoutBlock (k: SaleCheckoutInput): SaleSubmitNotice | null {
  if (k.automatic) {
    const f = k.fresh
    const changed = f === null || f.subtotal !== k.checkout.subtotal || f.tip !== k.checkout.tip || f.total !== k.checkout.total ||
      f.payable !== k.checkout.payable || f.change !== k.checkout.change
    if (k.quotedIssue || !k.payloadSubtotalMatches || f === null || !f.canSubmit || changed) {
      return warn('Verifica el cobro', f?.message || 'Los importes del carrito o de la venta cambiaron. Revisa antes de confirmar.')
    }
    if (!k.checkout.canSubmit) return warn('Verifica el cobro', k.checkout.message)
  } else if (k.unresolvedChange) {
    return warn('Método de pago pendiente', 'Espera a que cargue el método de pago antes de confirmar el cambio.')
  }
  if (k.manualCashChangeError || k.deliveryValueError) return warn('error', 'Completa los campos requeridos')
  return null
}

/**
 * Vuelto y domicilio deben ser números finitos antes de enviar.
 * @param change vuelto a enviar
 * @param delivery domicilio a enviar
 * @returns el aviso a mostrar o null
 */
export const saleAmountsIssue = (change: number, delivery: number): SaleSubmitNotice | null =>
  Number.isFinite(change) && Number.isFinite(delivery) ? null : warn('Verifica el cobro', 'Importe de domicilio o vuelto inválido.')

export interface SaleVariablesInput<TLine, TDelivery> {
  input: TLine[]
  cliId: unknown
  code: string
  tableId: unknown
  tableSessionId?: string | null
  expectedTableSessionVersion?: number | null
  pendingOrderId: string | null
  /** Versión leída al retomar la orden: si otro equipo la cambió, el back rechaza la venta. */
  pendingOrderVersion?: number | null
  change: number
  delivery: number
  tip: number
  /** Solo con checkout de domicilio activo. */
  deliveryCheckout: { input: TDelivery, checkoutTotal: unknown } | null
  payId: unknown
  shoppingCartRefCode: string
  discountType: string
  discountValue: number
  totalProductsPrice: number
}

/**
 * Variables de la mutación de venta.
 * @param v datos del pedido, cobro y descuento
 * @returns variables de registerSalesStore
 */
export function buildSaleVariables<TLine, TDelivery> (v: SaleVariablesInput<TLine, TDelivery>) {
  return {
    input: v.input,
    id: v.cliId,
    pCodeRef: v.code,
    tableId: v.tableId,
    // Cobro de una mesa abierta: el back la cierra en la misma transacción de la venta.
    ...(v.tableSessionId ? { tableSessionId: v.tableSessionId, expectedTableSessionVersion: v.expectedTableSessionVersion ?? null } : {}),
    // Pedido en espera: el back lo marca COMPLETED en la transacción de la venta.
    ...(v.pendingOrderId ? { pendingSaleId: v.pendingOrderId, ...((v.pendingOrderVersion !== null && v.pendingOrderVersion !== undefined) ? { expectedPendingSaleVersion: v.pendingOrderVersion } : {}) } : {}),
    change: v.change,
    valueDelivery: v.delivery,
    // Propina voluntaria fuera de totalProductsPrice; el back cobra neto + domicilio + propina.
    tip: v.tip,
    ...(v.deliveryCheckout ? { delivery: v.deliveryCheckout.input, expectedCheckoutTotal: v.deliveryCheckout.checkoutTotal } : {}),
    payId: v.payId,
    pickUp: 1,
    shoppingCartRefCode: v.shoppingCartRefCode,
    discount: { type: v.discountType, value: v.discountValue },
    totalProductsPrice: v.totalProductsPrice
  }
}

/** Claves que identifican un intento de venta ante el back (idempotencia por `pCodeRef`). */
export interface SaleAttemptKeys {
  code: string
  cartRef: string
}

/** Intento sin confirmar: mismas variables (salvo las claves) = misma intención de venta. */
export interface UnconfirmedSaleAttempt {
  fingerprint: string
  keys: SaleAttemptKeys
}

/** Marcadores que sustituyen las claves al comparar intenciones (no pueden aparecer en un código real). */
export const SALE_INTENT_PLACEHOLDER: SaleAttemptKeys = Object.freeze({ code: '\u0000code', cartRef: '\u0000cart' })

/**
 * Campos de las líneas que cambian sin que cambie la venta: `refCodePid` es aleatorio cada vez que se
 * reconstruye el carrito; existencias, control de inventario y fechas son del catálogo y se releen al reabrir
 * los complementos. Si entraran en la huella, reintentar tras una respuesta perdida cobraría dos veces.
 */
const NOT_INTENT_FIELDS: ReadonlySet<string> = new Set(['refCodePid', 'stock', 'manageStock', 'availableStock', 'reservedStock', 'createdAt', 'updatedAt'])

/**
 * Huella de la intención de venta: las variables construidas con `SALE_INTENT_PLACEHOLDER`.
 * Cualquier cambio de carrito, cliente, mesa, medio, importes o descuento produce otra huella.
 * @param variables variables de la mutación construidas con las claves marcadoras
 * @returns huella comparable
 */
export const saleIntentFingerprint = (variables: unknown): string =>
  JSON.stringify(variables, (key, value: unknown) => NOT_INTENT_FIELDS.has(key) ? undefined : value)

/**
 * F-01: sin caja activa, el back deduplica solo por `pCodeRef`. Si la respuesta de un intento
 * se pierde (timeout, red, reinicio del back) y el cajero reintenta la MISMA venta, se reutilizan
 * sus claves para que el back devuelva la venta ya registrada en vez de crear otra.
 * Una intención distinta (el carrito cambió) usa claves nuevas.
 * @param previous último intento sin confirmar, o null
 * @param fingerprint huella de la intención actual
 * @param fresh claves recién generadas
 * @returns las claves a enviar y si se reutilizaron
 */
export function resolveSaleAttemptKeys (
  previous: UnconfirmedSaleAttempt | null,
  fingerprint: string,
  fresh: SaleAttemptKeys
): { keys: SaleAttemptKeys, reused: boolean } {
  if (previous !== null && previous.fingerprint === fingerprint) return { keys: previous.keys, reused: true }
  return { keys: fresh, reused: false }
}

/** Mensaje exacto con que el back responde un `pCodeRef` ya registrado (register-sale.usecase `existingSale`). */
export const SALE_ALREADY_REGISTERED_MESSAGE = 'Sale already registered'

/**
 * R3: éxito que solo devuelve una venta existente (no se creó otra); no debe anunciarse como éxito genérico.
 * @param success `success` de registerSalesStore
 * @param message `message` de registerSalesStore
 * @returns true si es una venta ya registrada
 */
export const isAlreadyRegisteredSale = (success: unknown, message: unknown): boolean =>
  Boolean(success) && message === SALE_ALREADY_REGISTERED_MESSAGE

/** Ciclo de vida F-01 de las claves de una venta sin caja activa. */
export interface SaleAttemptTracker {
  /** Resuelve las claves de la intención actual y la deja como intento sin confirmar. */
  begin: (fingerprint: string, fresh: SaleAttemptKeys) => { keys: SaleAttemptKeys, reused: boolean }
  /**
   * El back confirmó la venta: olvida el intento.
   * @returns true si la confirmación es la venta YA registrada por un intento anterior (no se creó una nueva)
   */
  confirm: (reused: boolean, message: unknown) => boolean
  /** El carrito se vació: la intención terminó; los mismos productos después son otra venta. */
  reset: () => void
}

/** Almacenamiento mínimo del intento (sessionStorage en el navegador). */
export type SaleAttemptStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

/**
 * Hash no criptográfico (cyrb53, 53 bits) de la huella: el intento persistido no guarda cliente ni carrito.
 * @param text huella completa
 * @returns hash hexadecimal estable
 */
export function hashSaleIntent (text: string): string {
  let h1 = 0xdeadbeef
  let h2 = 0x41c6ce57
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i)
    h1 = Math.imul(h1 ^ ch, 2654435761)
    h2 = Math.imul(h2 ^ ch, 1597334677)
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909)
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16)
}

const readStoredAttempt = (raw: string | null): UnconfirmedSaleAttempt | null => {
  if (raw === null) return null
  const parsed: unknown = JSON.parse(raw)
  if (typeof parsed !== 'object' || parsed === null) return null
  const { fingerprint, keys } = parsed as Partial<UnconfirmedSaleAttempt>
  if (typeof fingerprint !== 'string' || fingerprint === '' || typeof keys !== 'object' || keys === null) return null
  if (typeof keys.code !== 'string' || keys.code === '' || typeof keys.cartRef !== 'string' || keys.cartRef === '') return null
  return { fingerprint, keys: { code: keys.code, cartRef: keys.cartRef } }
}

/**
 * Crea el registro del último intento sin confirmar. Con `storage` sobrevive a una recarga
 * (el carrito se restaura desde cookie); si el storage falla, degrada a memoria sin romper la venta.
 * @param storage acceso perezoso al storage (puede lanzar), o null para solo memoria
 * @param storageKey clave por tienda
 * @returns tracker de intentos
 */
export function createSaleAttemptTracker (storage: (() => SaleAttemptStorage) | null = null, storageKey = ''): SaleAttemptTracker {
  const persisted = (action: (store: SaleAttemptStorage) => void): void => {
    if (storage === null || storageKey === '') return
    try { action(storage()) } catch { /* storage inaccesible o lleno: se sigue en memoria */ }
  }
  let pending: UnconfirmedSaleAttempt | null = null
  persisted(store => {
    try {
      pending = readStoredAttempt(store.getItem(storageKey))
    } catch {
      pending = null
    }
    if (pending === null) store.removeItem(storageKey)
  })
  const forget = (): void => {
    pending = null
    persisted(store => store.removeItem(storageKey))
  }
  return {
    begin (fingerprint, fresh) {
      const hashed = hashSaleIntent(fingerprint)
      const resolved = resolveSaleAttemptKeys(pending, hashed, fresh)
      pending = { fingerprint: hashed, keys: resolved.keys }
      const attempt = pending
      persisted(store => store.setItem(storageKey, JSON.stringify(attempt)))
      return resolved
    },
    confirm (reused, message) {
      forget()
      return reused && message === SALE_ALREADY_REGISTERED_MESSAGE
    },
    reset: forget
  }
}

/**
 * Aviso de venta ya registrada (el back devolvió una venta existente, no creó otra).
 * @param message `message` de registerSalesStore
 * @param code referencia enviada
 * @param replayed true si se reutilizaron las claves de un intento anterior
 * @returns notificación warning, o null si la respuesta no es una venta ya registrada
 */
export function alreadyRegisteredSaleNotice (message: unknown, code: string, replayed: boolean): { title: string, backgroundColor: 'warning', description: string } | null {
  if (message !== SALE_ALREADY_REGISTERED_MESSAGE) return null
  return {
    title: 'Venta ya registrada',
    backgroundColor: 'warning',
    description: replayed
      ? `Esta venta ya estaba registrada (${code}). No se registró una nueva; verifica antes de cobrar de nuevo.`
      : `La referencia ${code} ya estaba registrada. No se registró una venta nueva; verifica antes de cobrar.`
  }
}

/**
 * ¿El envío terminó sin saber si el servidor registró la venta? Sin conexión, respuesta cortada o ilegible, o error 5xx.
 * Un error de GraphQL o un 4xx es una respuesta del servidor: la venta no se registró.
 * @param error error de la mutación de venta
 * @returns true si la venta pudo quedar registrada
 */
export function isSaleOutcomeUnknown (error: unknown): boolean {
  const { graphQLErrors, networkError } = (error ?? {}) as { graphQLErrors?: readonly unknown[], networkError?: { statusCode?: unknown } | null }
  if (!networkError || (graphQLErrors?.length ?? 0) > 0) return false
  const status = networkError.statusCode
  return !(typeof status === 'number' && status >= 400 && status < 500)
}

/**
 * Aviso de venta con resultado desconocido.
 * @param code referencia enviada
 * @returns notificación warning
 */
export function unknownSaleOutcomeNotice (code: unknown): { title: string, backgroundColor: 'warning', description: string } {
  const reference = typeof code === 'string' && code !== '' ? ` ${code}` : ''
  return {
    title: 'No sabemos si la venta quedó registrada',
    backgroundColor: 'warning',
    description: `Se perdió la conexión y la venta${reference} puede haber quedado registrada. Revisa Ventas antes de cobrar de nuevo, o reintenta sin cambiar nada: si ya quedó, no se duplica.`
  }
}
