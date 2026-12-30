import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals'
import { act, createElement } from 'react'

import { SALE_ALREADY_REGISTERED_MESSAGE } from './helpers/sale-submission.utils'

/**
 * Recargas, respuestas perdidas y pestañas: el carrito nunca debe quedar cobrable dos veces. `usePendingOrders` es el
 * real; solo se simula la red, con un servidor de órdenes que sigue la regla del back (id único y versión esperada).
 */
type Row = { id: string, ticket: string, status: string, version: number, snapshot: string, total: string, reference: string | null }
type Notice = { title: string, description: string, backgroundColor?: string, saleReference?: string }
const mockServer = {
  rows: new Map<string, Row>(),
  /** Qué pasa con el próximo guardado: LOST = se guarda y la respuesta no llega; DOWN = no llega al servidor. */
  next: [] as Array<'LOST' | 'DOWN' | 'REJECT'>,
  sent: [] as Array<Record<string, unknown>>,
  /** Respuesta del registro de la venta; null: no contesta nada útil. */
  sale: null as { success: boolean, message: string } | null
}
const mockNoop = () => undefined
const mockCookies = new Map<string, string>()

jest.mock('../../cookies', () => ({ Cookies: {
  get: (key: string) => mockCookies.get(key), set: (key: string, value: unknown) => { mockCookies.set(key, String(value)) }, remove: (key: string) => { mockCookies.delete(key) }
} }))
jest.mock('@apollo/client', () => {
  const client = { query: async () => ({ data: {} }), subscribe: () => ({ subscribe: () => ({ unsubscribe: mockNoop }) }), cache: { modify: mockNoop, evict: mockNoop, gc: mockNoop, identify: mockNoop }, refetchQueries: async () => [] }
  const base = { loading: false, error: undefined, refetch: async () => ({}), fetchMore: async () => ({}), subscribeToMore: () => mockNoop }
  const save = (input: { id: string, ticket: string, snapshot: string, total: string, expectedVersion?: number }) => {
    const mode = mockServer.next.shift()
    if (mode === 'DOWN') throw new Error('sin red')
    if (mode === 'REJECT') return { success: false, message: 'Stock insuficiente', code: 'INSUFFICIENT_STOCK' }
    const found = mockServer.rows.get(input.id)
    if (found && typeof input.expectedVersion === 'number' && input.expectedVersion !== found.version) return { success: false, message: 'cambió', code: 'CONFLICT' }
    const row = { id: input.id, ticket: input.ticket, snapshot: input.snapshot, total: input.total, status: 'PENDING', reference: null, version: (found?.version ?? 0) + 1 }
    mockServer.rows.set(row.id, row)
    if (mode === 'LOST') throw new Error('sin respuesta')
    return { success: true, message: '', code: null, pendingSale: row }
  }
  return {
    ...(jest.requireActual('@apollo/client') as object),
    useQuery: (document: { definitions: Array<{ name?: { value: string } }> }) => ({
      ...base, data: /pendingSales/i.test(document.definitions[0]?.name?.value ?? '') ? { pendingSales: [...mockServer.rows.values()] } : undefined
    }),
    useLazyQuery: () => [async () => ({ data: {} }), { data: undefined, loading: false }],
    useSubscription: () => ({ data: undefined }),
    useApolloClient: () => client,
    useMutation: (_document: unknown, options?: { onCompleted?: (data: unknown) => void }) => [async ({ variables }: { variables: Record<string, unknown> }) => {
      const input = variables.input as Parameters<typeof save>[0] | undefined
      if (input?.snapshot) return { data: { savePendingSale: save(input) } }
      if ('totalProductsPrice' in variables) {
        mockServer.sent.push(variables)
        if (mockServer.sale) {
          const data = { registerSalesStore: mockServer.sale }
          options?.onCompleted?.(data)
          return { data }
        }
      }
      return { data: {} }
    }, { loading: false }]
  }
})
jest.mock('../useManageQueryParams', () => ({ useManageQueryParams: () => ({ handleQuery: mockNoop }) }))
jest.mock('../useLogout', () => ({ useLogout: () => ({ onClickLogout: mockNoop }) }))
jest.mock('../useStore', () => ({ useStore: () => [{ idStore: 's1', createdAt: '2026-01-01' }, { loading: false }] }))

const product = (pId: string) => ({ pId, pName: pId, ProQuantity: 1, unitPrice: 10000, ProPrice: 10000, ProductPrice: 10000, dataExtra: [], dataOptional: [], free: false })
const cartState = (...ids: string[]) => ({ type: 'RESTORE_PENDING_ORDER', payload: { products: ids.map(product), discountType: 'PERCENT', discountPercent: 0, discountAmount: 0 } }) as never
const tab = { sessionId: 'tab-1', tableId: 't-1', version: 1, items: [{ pId: 'A', productName: 'A', quantity: 1, unitPrice: '10000', status: 'ACTIVE' }] }

describe('useSales: el carrito tras recargas y respuestas perdidas', () => {
  type Sales = ReturnType<typeof import('./index').useSales>
  type Tab = { sales: () => Sales, close: () => void }
  const notices: Notice[] = []
  let open: Tab[] = []

  const container = () => Object.assign(new EventTarget(), {
    nodeType: 1, nodeName: 'DIV', tagName: 'DIV', namespaceURI: 'http://www.w3.org/1999/xhtml', textContent: '', firstChild: null,
    ownerDocument: Object.assign(new EventTarget(), { nodeType: 9, activeElement: null, body: null })
  })
  const mount = async (): Promise<Tab> => {
    const { useSales } = await import('./index')
    const { createRoot } = await import('react-dom/client') as unknown as { createRoot: (node: unknown) => { render: (node: unknown) => void, unmount: () => void } }
    let current: Sales
    const Probe = () => { current = useSales({ sendNotification: (notice: Notice) => { notices.push(notice) } } as never); return null }
    const root = createRoot(container())
    await act(async () => { root.render(createElement(Probe)) })
    const opened: Tab = { sales: () => current, close: () => { act(() => { root.unmount() }); open = open.filter(item => item !== opened) } }
    open.push(opened)
    return opened
  }
  const run = async (work: () => unknown): Promise<void> => { await act(async () => { await work() }) }
  const ids = (from: Tab) => (from.sales().data.PRODUCT as Array<{ pId: string }>).map(line => line.pId)
  const saved = () => [...mockServer.rows.values()].map(row => (JSON.parse(row.snapshot) as { products: Array<{ pId: string }> }).products.map(line => line.pId))

  beforeEach(() => {
    Object.assign(globalThis, {
      IS_REACT_ACT_ENVIRONMENT: true, window: globalThis, HTMLIFrameElement: class {}, location: { hostname: 'localhost' },
      addEventListener: mockNoop, removeEventListener: mockNoop, localStorage: { getItem: () => null, setItem: mockNoop, removeItem: mockNoop }
    })
    process.env.NEXT_LOCAL_SALES_STORE = 'cart'
    mockCookies.clear(); mockServer.rows.clear(); mockServer.next.length = 0; mockServer.sent.length = 0; mockServer.sale = null; notices.length = 0
  })
  afterEach(() => { [...open].forEach(item => { item.close() }) })

  it('recargar mientras se cobra una mesa vacía el carrito, avisa y no deja una venta suelta', async () => {
    const before = await mount()
    await run(() => before.sales().handleLoadTableSession(tab as never))
    expect([ids(before), before.sales().values.tableSessionId]).toEqual([['A'], 'tab-1'])
    before.close()
    const after = await mount()
    expect(ids(after)).toEqual([])
    expect(notices.at(-1)).toMatchObject({ title: 'Vuelve a cobrar desde la mesa' })
    await run(() => after.sales().handleSubmit())
    expect(mockServer.sent.flatMap(sale => sale.input)).toEqual([])
    // Ya vacío, otra recarga no repite el aviso.
    after.close()
    await mount()
    expect(notices.filter(notice => notice.title === 'Vuelve a cobrar desde la mesa')).toHaveLength(1)
  })

  it('un carrito con productos de mesa sin su cuenta, aun mezclado con otros, no se cobra ni se pone en espera', async () => {
    const pos = await mount()
    await run(() => pos.sales().handleLoadTableSession(tab as never))
    await run(() => pos.sales().handleSavePendingOrder())
    expect([mockServer.rows.size, ids(pos)]).toEqual([0, ['A']])
    expect(notices.at(-1)).toMatchObject({ title: 'Cuenta de mesa' })
    const lines = pos.sales().data.PRODUCT
    await run(() => pos.sales().dispatch({ type: 'RESTORE_PENDING_ORDER', payload: { products: [...lines, product('B')], discountType: 'PERCENT', discountPercent: 0, discountAmount: 0 } } as never))
    await run(() => pos.sales().setValues({ ...pos.sales().values, tableSessionId: null }))
    await run(() => pos.sales().handleSubmit())
    expect(mockServer.sent).toEqual([])
    expect(notices.at(-1)).toMatchObject({ title: 'Vuelve a cobrar desde la mesa' })
    pos.close()
    expect(ids(await mount())).toEqual([])
  })

  it('cobrar la mesa con su cuenta sí envía la venta', async () => {
    const pos = await mount()
    await run(() => pos.sales().handleLoadTableSession(tab as never))
    await run(() => pos.sales().handleSubmit())
    expect(mockServer.sent).toHaveLength(1)
    expect(mockServer.sent[0]).toMatchObject({ tableSessionId: 'tab-1' })
    expect(mockServer.sent[0]).not.toHaveProperty('pendingSaleId')
  })

  it.each([
    ['nueva', 'Venta creada', 'success'],
    ['ya registrada', SALE_ALREADY_REGISTERED_MESSAGE, 'warning']
  ])('venta %s confirmada sin control de caja: vacía el carrito, no vuelve al recargar y avisa una vez con su referencia', async (_name, message, backgroundColor) => {
    const pos = await mount()
    await run(() => pos.sales().dispatch(cartState('A')))
    mockServer.sale = { success: true, message }
    await run(() => pos.sales().handleSubmit())
    expect(ids(pos)).toEqual([])
    expect(notices).toEqual([expect.objectContaining({ backgroundColor, saleReference: mockServer.sent[0].pCodeRef })])
    // Salir sin cerrar la confirmación y volver: no queda nada que cobrar otra vez.
    pos.close()
    const again = await mount()
    expect(ids(again)).toEqual([])
    await run(() => again.sales().handleSubmit())
    expect(mockServer.sent.flatMap(sale => sale.input)).toHaveLength(1)
  })

  it('venta rechazada: conserva el carrito y avisa el motivo sin referencia', async () => {
    const pos = await mount()
    await run(() => pos.sales().dispatch(cartState('A')))
    mockServer.sale = { success: false, message: 'Caja cerrada' }
    await run(() => pos.sales().handleSubmit())
    expect(ids(pos)).toEqual(['A'])
    expect(notices).toEqual([{ title: 'Error', backgroundColor: 'error', description: 'Caja cerrada' }])
  })

  it('guardar en espera con la respuesta perdida: reintentar, con otro contenido y tras recargar, deja una orden con el carrito de ahora', async () => {
    const first = await mount()
    await run(() => first.sales().dispatch(cartState('A')))
    mockServer.next = ['LOST']
    await run(() => first.sales().handleSavePendingOrder())
    expect([ids(first), saved()]).toEqual([['A'], [['A']]])
    first.close()
    const pos = await mount()
    await run(() => pos.sales().dispatch(cartState('A', 'B')))
    await run(() => pos.sales().handleSavePendingOrder())
    expect([ids(pos), saved(), pos.sales().activePendingOrderId]).toEqual([[], [['A', 'B']], null])
    // El siguiente pedido es otro.
    await run(() => pos.sales().dispatch(cartState('C')))
    await run(() => pos.sales().handleSavePendingOrder())
    expect(saved()).toEqual([['A', 'B'], ['C']])
  })

  it('cobrar el carrito cuyo guardado quedó sin respuesta cierra esa orden', async () => {
    const pos = await mount()
    await run(() => pos.sales().dispatch(cartState('A')))
    mockServer.next = ['LOST']
    await run(() => pos.sales().handleSavePendingOrder())
    await run(() => pos.sales().handleSubmit())
    expect(mockServer.sent[0]).toMatchObject({ pendingSaleId: [...mockServer.rows.keys()][0], expectedPendingSaleVersion: 1 })
  })

  it('si otro equipo cambió la orden antes del reintento, no la pisa ni crea otra', async () => {
    const pos = await mount()
    await run(() => pos.sales().dispatch(cartState('A')))
    mockServer.next = ['LOST']
    await run(() => pos.sales().handleSavePendingOrder())
    const [row] = mockServer.rows.values()
    mockServer.rows.set(row.id, { ...row, version: 2, snapshot: JSON.stringify({ products: [product('Z')], values: {} }) })
    await run(() => pos.sales().handleSavePendingOrder())
    expect([saved(), ids(pos)]).toEqual([[['Z']], ['A']])
    await run(() => pos.sales().setValues({ ...pos.sales().values, comment: 'x' }))
    expect(pos.sales().pendingOrderIssue?.kind).toBe('CHANGED')
  })

  it('un rechazo del servidor no deja vínculo; si nunca llegó, el reintento crea la orden una vez', async () => {
    const pos = await mount()
    await run(() => pos.sales().dispatch(cartState('A')))
    mockServer.next = ['REJECT', 'DOWN', 'REJECT']
    await run(() => pos.sales().handleSavePendingOrder())
    expect(pos.sales().activePendingOrderId).toBeNull()
    await run(() => pos.sales().handleSavePendingOrder())
    const id = pos.sales().activePendingOrderId
    expect(id).not.toBeNull()
    // Rechazado en el reintento: el primer envío pudo llegar, así que conserva el id.
    await run(() => pos.sales().handleSavePendingOrder())
    expect(pos.sales().activePendingOrderId).toBe(id)
    await run(() => pos.sales().handleSavePendingOrder())
    expect([...mockServer.rows.keys()]).toEqual([id])
  })

  it('dos pestañas: si una vacía el carrito, la otra conserva su orden al cobrar y al recargar', async () => {
    const snapshot = JSON.stringify({ products: [product('A')], values: {}, discountType: 'PERCENT', discountPercent: 0, discountAmount: 0, customer: null })
    mockServer.rows.set('order_1', { id: 'order_1', ticket: 'ESP-1', status: 'IN_PROGRESS', version: 3, snapshot, total: '10000', reference: null })
    mockCookies.set('cart', JSON.stringify({ PRODUCT: [product('A')], counter: 1, pendingLink: { orderId: 'order_1', version: 3, issue: null, storeId: 's1' } }))
    const [a, b] = [await mount(), await mount()]
    await run(() => b.sales().dispatch({ type: 'REMOVE_ALL_PRODUCTS' } as never))
    expect(b.sales().activePendingOrderId).toBeNull()
    // La otra pestaña reescribe el carrito completo con su orden.
    await run(() => a.sales().dispatch(cartState('A', 'B')))
    a.close()
    const again = await mount()
    expect([ids(again), again.sales().activePendingOrderId]).toEqual([['A', 'B'], 'order_1'])
    await run(() => again.sales().handleSubmit())
    expect(mockServer.sent[0]).toMatchObject({ pendingSaleId: 'order_1', expectedPendingSaleVersion: 3 })
  })

  it('el vínculo de otro comercio no pasa a esta sesión', async () => {
    mockCookies.set('cart', JSON.stringify({ PRODUCT: [product('A')], counter: 1, pendingLink: { orderId: 'order_1', version: 3, issue: null, storeId: 's2' } }))
    expect((await mount()).sales().activePendingOrderId).toBeNull()
  })
})
