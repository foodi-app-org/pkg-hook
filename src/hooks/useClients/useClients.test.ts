import { buildGetAllClientsVariables } from './index'

describe('buildGetAllClientsVariables', () => {
  it('usa clientes activos, orden más recientes y sin fechas por defecto', () => {
    expect(buildGetAllClientsVariables({})).toEqual({
      status: 'active',
      sort: 'newest',
      max: 100,
      page: 1,
      withCounts: false
    })
  })

  it('normaliza la búsqueda: recorta y colapsa espacios; vacía se omite', () => {
    expect(buildGetAllClientsVariables({ search: '   Ana    Gómez ' }).search).toBe('Ana Gómez')
    expect(buildGetAllClientsVariables({ search: '   ' })).not.toHaveProperty('search')
  })

  it('incluye el rango de fechas solo cuando se indica', () => {
    const from = '2026-01-01T00:00:00.000Z'
    const to = '2026-01-31T23:59:59.999Z'
    expect(buildGetAllClientsVariables({ fromDate: from, toDate: to })).toMatchObject({ fromDate: from, toDate: to })
    expect(buildGetAllClientsVariables({ fromDate: from })).not.toHaveProperty('toDate')
  })

  it('permite listar inactivos y solicitar contadores', () => {
    expect(buildGetAllClientsVariables({ status: 'inactive', withCounts: true, sort: 'name' })).toMatchObject({
      status: 'inactive',
      sort: 'name',
      withCounts: true
    })
  })
})
