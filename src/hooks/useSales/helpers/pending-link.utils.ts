import { isPendingSaleClosed, PENDING_SALE_CLOSED_MESSAGE } from './pending-sale-closed.utils'

import type { SaleSubmitNotice } from './sale-submission.utils'

/** Por qué el carrito retomado ya no se puede cobrar tal cual. */
export interface PendingOrderIssue {
  /** CHARGED: otra venta ya cobró la orden. CHANGED: otro equipo la modificó después de abrirla aquí. */
  kind: 'CHARGED' | 'CHANGED'
  message: string
  /** Venta que cobró la orden (solo CHARGED, si el servidor la informa). */
  saleReference: string | null
}

/** Orden en espera de la que salió el carrito, con la versión que se leyó al retomarla. */
export interface PendingLink {
  orderId: string
  version: number | null
  issue: PendingOrderIssue | null
  /** Orden nueva enviada a guardar cuya respuesta no llegó: puede existir ya. Se reintenta con este id y ticket. */
  ticket?: string
  /** Comercio del vínculo: el carrito de otra sesión no hereda la orden. */
  storeId?: string
}

type SaleRejection = { type?: string | null, message?: string | null, context?: unknown } | null

const CHARGED_MESSAGE = 'Esta orden ya se cobró en otro equipo. No se registró otra venta.'
export const CHANGED_MESSAGE = 'La orden cambió en otro equipo después de que la abriste. Actualízala antes de cobrar.'

/**
 * Qué pasa con la orden vinculada cuando el servidor rechaza la venta. Solo se desvincula si la orden fue cancelada
 * o borrada: si ya se cobró, el carrito queda vinculado y bloqueado para que repetir «Cobrar» no venda dos veces.
 * @param link Orden vinculada.
 * @param errors `errors[]` de `registerSalesStore`.
 * @returns Vínculo resultante y el aviso para el cajero (null si el rechazo no es de la orden en espera).
 */
export const linkAfterRejection = (link: PendingLink | null, errors: ReadonlyArray<SaleRejection> | null | undefined): { link: PendingLink | null, message: string | null } => {
  const find = (type: string) => (Array.isArray(errors) ? errors : []).find(error => error?.type === type)
  const charged = find('pendingSale.ALREADY_CHARGED')
  if (charged) {
    const context = (charged.context ?? {}) as { key?: unknown, label?: unknown }
    const issue: PendingOrderIssue = {
      kind: 'CHARGED',
      message: charged.message || CHARGED_MESSAGE,
      saleReference: context.key === 'saleReference' && typeof context.label === 'string' ? context.label : null
    }
    return { link: link && { ...link, issue }, message: issue.message }
  }
  const changed = find('pendingSale.CONFLICT')
  if (changed) {
    const message = changed.message || CHANGED_MESSAGE
    return { link: link && { ...link, issue: { kind: 'CHANGED', message, saleReference: null } }, message }
  }
  if (isPendingSaleClosed(errors)) return { link: null, message: PENDING_SALE_CLOSED_MESSAGE }
  return { link, message: null }
}

/**
 * Problema vigente de la orden vinculada. Además del rechazo del servidor, la lista en tiempo real avisa antes de
 * cobrar si otro equipo guardó una versión más nueva.
 * @param link Orden vinculada.
 * @param listed Orden tal como está en la lista de espera.
 * @returns Problema o null.
 */
export const pendingIssueOf = (link: PendingLink | null, listed: { version?: number } | undefined): PendingOrderIssue | null => {
  if (!link || link.issue) return link?.issue ?? null
  return link.version !== null && typeof listed?.version === 'number' && listed.version > link.version
    ? { kind: 'CHANGED', message: CHANGED_MESSAGE, saleReference: null }
    : null
}

/**
 * Cobrar un carrito cuya orden ya se cobró, o que cambió, exige una decisión explícita antes de reintentar.
 * @param issue Problema vigente.
 * @returns Aviso que bloquea el cobro, o null.
 */
export const pendingIssueBlock = (issue: PendingOrderIssue | null): SaleSubmitNotice | null => issue && {
  title: issue.kind === 'CHARGED' ? 'Orden ya cobrada' : 'La orden cambió',
  backgroundColor: 'warning',
  description: issue.kind === 'CHARGED'
    ? `${issue.message} Vacía el carrito o conviértelo en una venta nueva.`
    : issue.message
}

/**
 * ¿Se puede guardar el carrito en la lista de espera? Si salió de una orden que ya no está activa a nombre de este
 * cajero, guardarlo crearía una segunda orden con los mismos productos.
 * @param link Orden vinculada.
 * @param issue Problema vigente.
 * @param stillActive La orden sigue en curso en la lista.
 * @returns Aviso que bloquea el guardado, o null.
 */
export const pendingSaveBlock = (link: PendingLink | null, issue: PendingOrderIssue | null, stillActive: boolean): SaleSubmitNotice | null => {
  if (!link) return null
  if (issue) return pendingIssueBlock(issue)
  return stillActive ? null : {
    title: 'Orden en espera',
    backgroundColor: 'warning',
    description: 'La orden ya no está en la lista de espera: otro equipo la cobró, la canceló o la borró. No se guardó para no duplicarla. Cóbrala (si ya se cobró, te avisaremos y no se cobrará otra vez) o vacía el carrito.'
  }
}

/** Versión con la que nace una orden. Al reintentar, si otro equipo ya la cambió, el servidor responde CONFLICT. */
export const NEW_ORDER_VERSION = 1

/**
 * Id y ticket de una orden nueva: los genera el equipo para que reintentar el guardado no cree otra.
 * @returns Id y ticket.
 */
export const createPendingOrderKey = (): { id: string, ticket: string } => {
  const random = (length: number): string => Math.random().toString(36).slice(2, 2 + length).toUpperCase()
  return {
    id: `pending_${Date.now()}_${random(8)}`,
    ticket: `ESP-${Date.now().toString(36).slice(-5).toUpperCase()}${random(3)}`
  }
}

/**
 * El carrito sobrevive a una recarga (cookie) y su orden viaja en la misma cookie: por separado, otra pestaña podía
 * borrar la orden y dejar el carrito, que se cobraría como una venta suelta.
 * @param cart Carrito leído de la cookie.
 * @returns Vínculo guardado o null.
 */
export const readPendingLink = (cart: unknown): PendingLink | null => {
  const value = (cart as { pendingLink?: Partial<PendingLink> | null } | null)?.pendingLink
  if (!value || typeof value.orderId !== 'string' || !value.orderId) return null
  const issue = value.issue && (value.issue.kind === 'CHARGED' || value.issue.kind === 'CHANGED') ? value.issue : null
  return {
    orderId: value.orderId,
    version: typeof value.version === 'number' ? value.version : null,
    issue,
    ...(typeof value.ticket === 'string' && value.ticket ? { ticket: value.ticket } : {}),
    ...(typeof value.storeId === 'string' && value.storeId ? { storeId: value.storeId } : {})
  }
}

/**
 * Vínculo guardado por la versión anterior, aparte del carrito. Leerlo lo borra: desde entonces viaja en la cookie.
 * @param storeId Comercio de la sesión.
 * @returns Vínculo anterior o null.
 */
export const takeLegacyPendingLink = (storeId: string): PendingLink | null => {
  const key = `pos:waitlist-link:${storeId}`
  try {
    const saved = localStorage.getItem(key)
    if (!saved) return null
    localStorage.removeItem(key)
    return readPendingLink({ pendingLink: JSON.parse(saved) })
  } catch { return null }
}
