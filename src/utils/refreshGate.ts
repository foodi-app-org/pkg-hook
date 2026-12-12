/** Intervalo mínimo entre relecturas automáticas (foco/visibilidad/montaje) de una misma consulta. */
export const AUTO_REFRESH_MIN_MS = 30_000

export interface RefreshGate {
  /**
   * Reserva una relectura de `key`: true si la última fue hace al menos el intervalo mínimo (y la registra).
   * Compartido por todas las instancias, varios consumidores de la misma consulta disparan una sola petición.
   */
  tryAcquire: (key: string, now?: number) => boolean
  /** Olvida `key` (o todo): la próxima relectura pasa de inmediato. */
  reset: (key?: string) => void
}

/**
 * Limita relecturas automáticas: foco y visibilitychange llegan juntos, Electron enfoca al cerrar cada
 * diálogo nativo y cada consumidor montado se suscribe por su cuenta.
 * @param minIntervalMs intervalo mínimo entre relecturas de una misma clave.
 * @returns registro de relecturas.
 */
export const createRefreshGate = (minIntervalMs = AUTO_REFRESH_MIN_MS): RefreshGate => {
  const lastAt = new Map<string, number>()
  return {
    tryAcquire: (key, now = Date.now()) => {
      const at = lastAt.get(key)
      if (at !== undefined && now - at < minIntervalMs) return false
      lastAt.set(key, now)
      return true
    },
    reset: key => { if (key === undefined) lastAt.clear(); else lastAt.delete(key) }
  }
}

/** Registro compartido de la app. */
export const autoRefreshGate = createRefreshGate()
