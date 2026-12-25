import { useState } from 'react'

/**
 * Último valor no nulo recibido. Los modales se cierran poniendo su entidad a
 * null; esto mantiene el contenido visible durante la animación de cierre.
 * @param value - Entidad mostrada, o null al cerrar.
 * @returns El valor actual o, si es null, el último que hubo.
 */
export const useLastShown = <T>(value: T | null): T | null => {
  const [shown, setShown] = useState(value)
  if (value !== null && value !== shown) {setShown(value)}
  return value ?? shown
}
