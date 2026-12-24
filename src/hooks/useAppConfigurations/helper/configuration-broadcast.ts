/** Grupo de ajustes que cambió: basta para que las demás pestañas vuelvan a leerlo del servidor. */
export interface ConfigurationChange {
  scope: string
  componentName: string
}

const CHANNEL = 'pos-configuration-updates-v1'

/**
 * Valida un mensaje recibido de otra pestaña.
 * @param data - Mensaje del canal.
 * @returns El cambio, o null si el mensaje no tiene la forma esperada.
 */
export const parseConfigurationChange = (data: unknown): ConfigurationChange | null => {
  const change = data as Partial<ConfigurationChange> | null
  return typeof change?.scope === 'string' && change.scope !== '' && typeof change.componentName === 'string' && change.componentName !== ''
    ? { scope: change.scope, componentName: change.componentName }
    : null
}

/**
 * Avisa a las demás pestañas y ventanas del navegador que un ajuste cambió, para que lo relean
 * (esta pestaña ya lo tiene en el caché de Apollo). El mensaje no lleva el valor: cada pestaña
 * lo consulta al servidor. Mejor esfuerzo: sin BroadcastChannel se verá al recargar.
 * @param change - Ámbito y componente del ajuste guardado o restablecido.
 */
export const publishConfigurationChanged = (change: ConfigurationChange): void => {
  if (typeof window === 'undefined' || parseConfigurationChange(change) === null) return
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      const channel = new BroadcastChannel(CHANNEL)
      try { channel.postMessage({ scope: change.scope, componentName: change.componentName }) } finally { channel.close() }
    }
  } catch { /* navegación privada o sin BroadcastChannel */ }
}

/**
 * Escucha los cambios de ajustes publicados por otras pestañas.
 * @param listener - Recibe el ámbito y el componente que cambiaron.
 * @returns Función para dejar de escuchar.
 */
export const subscribeConfigurationChanged = (listener: (change: ConfigurationChange) => void): (() => void) => {
  if (typeof window === 'undefined') return () => {}
  let channel: BroadcastChannel | undefined
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      channel = new BroadcastChannel(CHANNEL)
      channel.onmessage = event => {
        const change = parseConfigurationChange(event.data)
        if (change !== null) listener(change)
      }
    }
  } catch { channel?.close(); channel = undefined }
  return () => { channel?.close() }
}
