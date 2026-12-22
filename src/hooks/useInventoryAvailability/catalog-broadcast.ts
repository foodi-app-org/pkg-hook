import type { RemovedUnit } from './cache'

/** Unidad del catálogo cuyos datos (no el stock) cambiaron: p. ej. el precio de un producto. */
export type UpdatedUnit = RemovedUnit

const EVENT = 'pos:catalog-units-updated'
const CHANNEL = 'pos-catalog-updates-v1'

/**
 * Valida un mensaje recibido de otra pestaña: solo unidades con tipo e id de texto.
 * Los ids son UUID: no hace falta la tienda, una unidad ajena nunca coincide con una línea abierta.
 * @param data - Mensaje del canal.
 * @returns Unidades válidas (vacío si el mensaje no tiene la forma esperada).
 */
export const parseUpdatedUnits = (data: unknown): UpdatedUnit[] => {
  const units = (data as { units?: unknown } | null)?.units
  if (!Array.isArray(units)) return []
  return units
    .filter((unit): unit is { unitType: string, unitId: string | number } =>
      typeof unit?.unitType === 'string' && (typeof unit?.unitId === 'string' || typeof unit?.unitId === 'number'))
    .map(unit => ({ unitType: unit.unitType, unitId: String(unit.unitId) }) as UpdatedUnit)
}

/**
 * Avisa a esta ventana y a las demás pestañas del navegador que estas unidades cambiaron
 * (sin esperar al WebSocket, que cubre los otros equipos). Mejor esfuerzo: si falla, el foco
 * o el rechazo `pricing.mismatch` del back siguen protegiendo el cobro.
 * @param units - Unidades editadas.
 */
export const publishCatalogUnitsUpdated = (units: readonly UpdatedUnit[]): void => {
  if (typeof window === 'undefined' || units.length === 0) return
  const message = { units: units.map(unit => ({ unitType: unit.unitType, unitId: String(unit.unitId) })) }
  try { window.dispatchEvent(new CustomEvent(EVENT, { detail: message })) } catch { /* sin CustomEvent: solo otras pestañas */ }
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      const channel = new BroadcastChannel(CHANNEL)
      try { channel.postMessage(message) } finally { channel.close() }
    }
  } catch { /* navegación privada o sin BroadcastChannel: queda el WebSocket */ }
}

/**
 * Escucha los cambios publicados en esta ventana y en otras pestañas.
 * @param listener - Recibe las unidades cambiadas (nunca vacío).
 * @returns Función para dejar de escuchar.
 */
export const subscribeCatalogUnitsUpdated = (listener: (units: UpdatedUnit[]) => void): (() => void) => {
  if (typeof window === 'undefined') return () => {}
  const deliver = (data: unknown): void => {
    const units = parseUpdatedUnits(data)
    if (units.length > 0) listener(units)
  }
  const local = (event: Event): void => { deliver((event as CustomEvent<unknown>).detail) }
  window.addEventListener(EVENT, local)
  let channel: BroadcastChannel | undefined
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      channel = new BroadcastChannel(CHANNEL)
      channel.onmessage = event => { deliver(event.data) }
    }
  } catch { channel?.close(); channel = undefined }
  return () => {
    window.removeEventListener(EVENT, local)
    channel?.close()
  }
}
