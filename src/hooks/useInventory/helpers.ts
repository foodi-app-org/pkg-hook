import type { InventoryEntryResult } from './useInventoryEntry'

export type GraphQLErrorLike = { message: string, extensions?: { code?: unknown } | null }

/**
 * Mensaje de un rechazo que el servidor sí respondió (permiso, datos). Un error interno o sin código no
 * prueba nada: la escritura pudo aplicarse.
 * @param errors Errores GraphQL de la respuesta o de la excepción.
 * @returns Mensaje del rechazo, o null si el resultado es desconocido.
 */
export const serverRejection = (errors: readonly GraphQLErrorLike[] | null | undefined): string | null => {
  const [first] = errors ?? []
  if (!first || (first.extensions?.code ?? 'INTERNAL_SERVER_ERROR') === 'INTERNAL_SERVER_ERROR') return null
  return first.message
}

/**
 * Resultado de registrar una entrada. El cliente puede usar `errorPolicy: 'all'`: un rechazo llega como
 * respuesta sin datos y con `errors`, no como excepción.
 * @param result Respuesta de la mutación, si llegó.
 * @param errors Errores GraphQL, de la respuesta o de la excepción.
 * @returns La respuesta, el rechazo, o `unknown: true` si no se sabe si se aplicó.
 */
export const entryOutcome = (result: InventoryEntryResult | null | undefined, errors: readonly GraphQLErrorLike[] | null | undefined): InventoryEntryResult => {
  if (result) return result
  const rejection = serverRejection(errors)
  return rejection !== null
    ? { success: false, message: rejection }
    : { success: false, unknown: true, message: 'No se pudo confirmar la entrada. Revisa la conexión y vuelve a intentarlo: no se duplicará.' }
}
