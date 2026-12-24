import { autoRefreshGate } from '../../utils/refreshGate'

const EVENT = 'pos:delivery-catalog-changed'
const CHANNEL = 'pos-delivery-catalog-v1'
/**
 * Avisa a esta y a otras pestañas que cambió el catálogo de domicilios.
 * @param storeId Comercio del catálogo.
 */
export function publishDeliveryCatalogChange(storeId: string): void {
  if (typeof window === 'undefined' || !storeId) return
  window.dispatchEvent(new CustomEvent(EVENT, { detail: storeId }))
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      const channel = new BroadcastChannel(CHANNEL)
      try { channel.postMessage(storeId) } finally { channel.close() }
    }
  } catch { /* Cross-tab synchronization is best-effort; focus refresh remains. */ }
}
/**
 * Escucha los cambios del catálogo de domicilios.
 * @param storeId Comercio del catálogo.
 * @param refresh Se llama con cada cambio.
 * @returns Función que cancela la escucha.
 */
export function subscribeDeliveryCatalog(storeId: string, refresh: () => void): () => void {
  if (typeof window === 'undefined' || !storeId) return () => {}
  const local = (event: Event) => { if ((event as CustomEvent<unknown>).detail === storeId) refresh() }
  window.addEventListener(EVENT, local)
  let channel: BroadcastChannel | undefined
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      channel = new BroadcastChannel(CHANNEL)
      channel.onmessage = event => { if (event.data === storeId) refresh() }
    }
  } catch { channel?.close(); channel = undefined }
  // Cambios publicados (misma ventana u otra pestaña) releen al instante; el foco, como mucho una vez
  // cada AUTO_REFRESH_MIN_MS por tienda entre todos los suscriptores.
  const onFocus = () => { if (autoRefreshGate.tryAcquire(`deliveryMethods:${storeId}`)) refresh() }
  window.addEventListener('focus', onFocus)
  return () => { window.removeEventListener(EVENT, local); window.removeEventListener('focus', onFocus); channel?.close() }
}
