import {
  boardFilterKey, boardOrders, boardPageInfo, boardPageRequests, pagesOutOfRange, SALES_LIST_PAGE
} from './index'

const page = (columnIds: string[], currentPage: number, totalRecords: number, codes: string[], size = 2) => ({
  columnIds, pagination: { totalRecords, totalPages: Math.ceil(totalRecords / size), currentPage }, data: codes.map(pCodeRef => ({ pCodeRef }))
})

describe('useOrdersFromStore — lógica de paginación del tablero', () => {
  it('tablero: una página por columna, cada una con su número; listado: una página global', () => {
    expect(boardPageRequests('columns', ['A', 'B'], { A: 3 })).toEqual([
      { key: 'A', columnIds: ['A'], page: 3 }, { key: 'B', columnIds: ['B'], page: 1 }])
    expect(boardPageRequests('list', ['A', 'B'], { [SALES_LIST_PAGE]: 2, A: 9 })).toEqual([
      { key: SALES_LIST_PAGE, columnIds: ['A', 'B'], page: 2 }])
    expect(boardPageRequests('columns', [], {})).toEqual([])
  })

  it('estado de página por clave, en el orden pedido', () => {
    const requested = boardPageRequests('columns', ['A', 'B'], { A: 2 })
    expect(boardPageInfo([page(['A'], 2, 5, ['A3', 'A4']), page(['B'], 1, 0, [])], requested)).toEqual({
      A: { page: 2, totalPages: 3, totalRecords: 5 }, B: { page: 1, totalPages: 0, totalRecords: 0 } })
  })

  it('órdenes de todas las páginas sin repetir', () => {
    expect(boardOrders([page(['A'], 1, 2, ['X1', 'X2']), page(['B'], 1, 2, ['X2', 'X3'])]).map(o => o.pCodeRef)).toEqual(['X1', 'X2', 'X3'])
  })

  it('una columna que se achica vuelve a su última página (o a la 1 si quedó vacía)', () => {
    expect(pagesOutOfRange({ A: 4, B: 2, C: 1 }, {
      A: { page: 4, totalPages: 2, totalRecords: 4 }, B: { page: 2, totalPages: 0, totalRecords: 0 }, C: { page: 1, totalPages: 1, totalRecords: 1 } })).toEqual({ A: 2, B: 1 })
  })

  it('cualquier filtro cambia la identidad (reinicia páginas); las columnas solo en el listado', () => {
    const base = { from: 'a', to: 'b', sort: 'NEWEST' as const, layout: 'columns' as const, columnIds: ['A'], pageSize: 20 }
    const key = boardFilterKey(base)
    for (const change of [{ from: 'z' }, { to: 'z' }, { search: 'x' }, { channel: 1 }, { tableId: 't' }, { sort: 'OLDEST' as const }, { layout: 'list' as const }, { pageSize: 10 }]) {
      expect(boardFilterKey({ ...base, ...change })).not.toBe(key)
    }
    expect(boardFilterKey({ ...base, columnIds: ['A', 'B'] })).toBe(key)
    expect(boardFilterKey({ ...base, layout: 'list', columnIds: ['A', 'B'] })).not.toBe(boardFilterKey({ ...base, layout: 'list' }))
  })
})
