interface PageState {
  skip: boolean
  loading: boolean
  page?: number
  totalPages: number
}

/**
 * Con 'cache-and-network', una página ya cacheada llega con datos al instante y `loading`
 * en true mientras revalida en segundo plano: solo una página sin caché carga "sin datos".
 * @param loading - Estado de red de la consulta.
 * @param hasData - Si la consulta tiene resultado para las variables actuales.
 * @returns true si no hay nada que pintar mientras llega la respuesta.
 */
export const isLoadingWithoutData = (loading: boolean, hasData: boolean): boolean => loading && !hasData

/**
 * Mientras llega una búsqueda, página o filtro nuevo se conserva la respuesta anterior. Una anterior vacía
 * no sirve: mostraría «sin resultados» antes de saberlo.
 * @param loading Hay una consulta en curso.
 * @param data Respuesta actual.
 * @param previous Respuesta anterior.
 * @returns Respuesta que se muestra.
 */
export const keepPreviousPage = <T extends { productFoodsAll?: { data?: unknown[] | null } | null }>(
  loading: boolean, data: T | undefined, previous: T | undefined
): T | undefined => data ?? (loading && (previous?.productFoodsAll?.data?.length ?? 0) > 0 ? previous : undefined)

/**
 * Precarga la página siguiente solo con la actual resuelta y si existe una siguiente.
 * @param state - Estado de la consulta y paginación.
 * @param state.skip - Si la consulta está omitida.
 * @param state.loading - Si la página actual sigue cargando.
 * @param state.page - Página actual (1-based).
 * @param state.totalPages - Total de páginas reportado por el servidor.
 * @returns true si conviene precargar page + 1.
 */
export const shouldPrefetchNextPage = ({ skip, loading, page, totalPages }: PageState): boolean =>
  !skip && !loading && typeof page === 'number' && page >= 1 && page < totalPages
