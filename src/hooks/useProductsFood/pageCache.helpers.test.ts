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
