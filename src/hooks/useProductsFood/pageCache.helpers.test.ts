import { keepPreviousPage } from './pageCache.helpers'
import { isLoadingWithoutData, shouldPrefetchNextPage } from './pageCache.helpers'

describe('isLoadingWithoutData', () => {
  it('página sin caché: carga sin datos', () => expect(isLoadingWithoutData(true, false)).toBe(true))
  it('página cacheada revalidando: se pinta la caché', () => expect(isLoadingWithoutData(true, true)).toBe(false))
  it('resuelta sin resultados: no está cargando', () => expect(isLoadingWithoutData(false, false)).toBe(false))
})

describe('shouldPrefetchNextPage', () => {
  const base = { skip: false, loading: false, page: 1, totalPages: 3 }
  it('precarga la siguiente cuando existe', () => expect(shouldPrefetchNextPage(base)).toBe(true))
  it('no precarga desde la última página', () => expect(shouldPrefetchNextPage({ ...base, page: 3 })).toBe(false))
  it('no precarga mientras la actual carga', () => expect(shouldPrefetchNextPage({ ...base, loading: true })).toBe(false))
  it('no precarga si la consulta se omite', () => expect(shouldPrefetchNextPage({ ...base, skip: true })).toBe(false))
  it('no precarga sin paginación', () => {
    expect(shouldPrefetchNextPage({ ...base, page: undefined })).toBe(false)
    expect(shouldPrefetchNextPage({ ...base, totalPages: 0 })).toBe(false)
  })
})

describe('keepPreviousPage', () => {
  const page = (size: number) => ({ productFoodsAll: { data: Array.from({ length: size }, () => ({})) } })
  const previous = page(2)

  it('conserva la página anterior solo mientras la nueva está pendiente', () => {
    expect(keepPreviousPage(true, undefined, previous)).toBe(previous)
    expect(keepPreviousPage(false, undefined, previous)).toBeUndefined()
    const next = page(0)
    expect(keepPreviousPage(true, next, previous)).toBe(next)
  })

  it('una anterior vacía no se conserva: no anticipa «sin resultados»', () => {
    expect(keepPreviousPage(true, undefined, page(0))).toBeUndefined()
  })
})
