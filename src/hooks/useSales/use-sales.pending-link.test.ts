import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals'
import { act, createElement } from 'react'

import type { PendingOrder } from './types/pending-orders.types'

/**
 * El cableado de useSales con la orden en espera: qué viaja al servidor y qué puede hacer el cajero después de cada
 * respuesta. El paquete prueba en Node, sin DOM: react-dom monta sobre un contenedor mínimo y el hook no pinta nada.
 */
type Order = PendingOrder
type Notice = { title: string, description: string, backgroundColor: string }
const mockServer = {
  orders: [] as Order[],
  /** Respuesta de la próxima venta. */
  sale: {} as Record<string, unknown>,
  /** Error de la próxima venta, si la petición falla. */
  failure: null as unknown,
  sent: [] as Array<Record<string, unknown>>,
  saved: [] as Array<{ kind: 'create' | 'update', version?: number }>,
  /** Último carrito enviado a guardar. */
  payload: {} as Record<string, unknown>
}
const mockNoop = () => undefined
const mockCookies = new Map<string, string>()

jest.mock('../../cookies', () => ({ Cookies: {
  get: (key: string) => mockCookies.get(key), set: (key: string, value: unknown) => { mockCookies.set(key, typeof value === 'string' ? value : JSON.stringify(value)) },
  remove: (key: string) => { mockCookies.delete(key) }
} }))
jest.mock('@apollo/client', () => {
  const client = { query: async () => ({ data: {} }), subscribe: () => ({ subscribe: () => ({ unsubscribe: mockNoop }) }), cache: {}, refetchQueries: async () => [] }
  return {
    ...(jest.requireActual('@apollo/client') as object),
    useQuery: () => ({ data: undefined, loading: false, error: undefined, refetch: async () => ({}), fetchMore: async () => ({}), subscribeToMore: () => mockNoop }),
    useLazyQuery: () => [async () => ({ data: {} }), { data: undefined, loading: false }],
    useSubscription: () => ({ data: undefined }),
    useApolloClient: () => client,
    useMutation: (document: { definitions: Array<{ name?: { value: string } }> }, options?: { onCompleted?: (data: unknown) => void, onError?: (error: unknown, options: unknown) => void }) => [
      async ({ variables }: { variables: Record<string, unknown> }) => {
        if (!('expectedPendingSaleVersion' in variables || 'totalProductsPrice' in variables)) return { data: {} }
        mockServer.sent.push(variables)
        // Igual que Apollo: con `onError`, la promesa se resuelve sin datos.
        if (mockServer.failure) { options?.onError?.(mockServer.failure, { variables }); return { data: undefined, errors: mockServer.failure } }
        const data = { registerSalesStore: mockServer.sale }
        options?.onCompleted?.(data)
        return { data }
      }, { loading: false }]
  }
})
jest.mock('../useManageQueryParams', () => ({ useManageQueryParams: () => ({ handleQuery: mockNoop }) }))
jest.mock('../useLogout', () => ({ useLogout: () => ({ onClickLogout: mockNoop }) }))
jest.mock('../useStore', () => ({ useStore: () => [{ idStore: 's1', createdAt: '2026-01-01' }, { loading: false }] }))
jest.mock('./usePendingOrders', () => ({ usePendingOrders: () => ({
  pendingOrders: mockServer.orders, activePendingOrders: mockServer.orders, pendingOrdersCount: mockServer.orders.length, isPendingOrdersReady: true,
  resumePendingOrder: async (id: string) => mockServer.orders.find(order => order.id === id) ?? null,
  savePendingOrder: async (order: Order) => { mockServer.saved.push({ kind: 'create' }); return { ...order, id: 'new', ticket: 'ESP-NEW' } },
  updatePendingOrder: async (id: string, changes: { version?: number }) => {
    mockServer.saved.push({ kind: 'update', version: changes.version })
    mockServer.payload = changes as Record<string, unknown>
    const order = mockServer.orders.find(item => item.id === id)
    return order ? { ...order, version: (order.version ?? 0) + 1 } : null
  },
  updatePendingStatus: async () => null, removePendingOrder: async () => true, clearPendingOrders: async () => undefined,
  persistPendingOrder: async () => null, searchPendingOrders: () => []
}) }))

const product = (pId: string, price: number) => ({ pId, pName: `Producto ${pId}`, ProQuantity: 1, unitPrice: price, ProPrice: price, ProductPrice: price, dataExtra: [], dataOptional: [], free: false })
const order = (version: number, products = [product('A', 10000)]): Order => ({
  id: 'order_1', ticket: 'ESP-1', status: 'IN_PROGRESS', reference: '', products, values: { change: '', cliId: '', comment: '', tableId: '', valueDelivery: '' },
  discountType: null, discountPercent: 0, discountAmount: 0, customer: null, total: 10000, createdAt: '', updatedAt: '', syncStatus: 'SYNCED', version, lockedByOther: false
}) as unknown as Order

const charged = { success: false, message: 'ya cobrada', errors: [{ path: ['pendingSaleId'], type: 'pendingSale.ALREADY_CHARGED', message: 'La orden ESP-1 ya se cobró con la venta T-9: no se registró otra venta.', context: { key: 'saleReference', label: 'T-9' } }] }
const changed = { success: false, message: 'cambió', errors: [{ type: 'pendingSale.CONFLICT', message: 'La orden ESP-1 cambió en otro equipo.' }] }
const cancelled = { success: false, message: 'cancelada', errors: [{ type: 'pendingSale.CLOSED', message: 'cancelada' }] }

describe('useSales: orden en espera vinculada al carrito', () => {
  type Sales = ReturnType<typeof import('./index').useSales>
  let sales: Sales
  let unmount: () => void = mockNoop
  const notices: Notice[] = []
  const storage = new Map<string, string>()

  const mount = async (): Promise<void> => {
    const { useSales } = await import('./index')
    const { createRoot } = await import('react-dom/client') as unknown as { createRoot: (node: unknown) => { render: (node: unknown) => void, unmount: () => void } }
    const Probe = () => { sales = useSales({ sendNotification: (notice: Notice) => { notices.push(notice) } } as never); return null }
    const root = createRoot(container())
    await act(async () => { root.render(createElement(Probe)) })
    unmount = () => { act(() => { root.unmount() }) }
  }
  const run = async (work: () => unknown): Promise<void> => { await act(async () => { await work() }) }
  const cart = () => (sales.data.PRODUCT as Array<{ pId: string }>).map(line => line.pId)
  const container = () => {
    const document = Object.assign(new EventTarget(), { nodeType: 9, activeElement: null, body: null }) as unknown as Record<string, unknown>
    return Object.assign(new EventTarget(), { nodeType: 1, nodeName: 'DIV', tagName: 'DIV', namespaceURI: 'http://www.w3.org/1999/xhtml', ownerDocument: document, textContent: '', firstChild: null })
  }

  beforeEach(async () => {
    Object.assign(globalThis, {
      IS_REACT_ACT_ENVIRONMENT: true, window: globalThis, HTMLIFrameElement: class {}, location: { hostname: 'localhost' },
      addEventListener: mockNoop, removeEventListener: mockNoop,
      localStorage: { getItem: (k: string) => storage.get(k) ?? null, setItem: (k: string, v: string) => { storage.set(k, v) }, removeItem: (k: string) => { storage.delete(k) } }
    })
    process.env.NEXT_LOCAL_SALES_STORE = 'cart'
    storage.clear(); mockCookies.clear(); notices.length = 0
    mockServer.sent.length = 0; mockServer.saved.length = 0
    mockServer.orders = [order(3)]
    mockServer.sale = charged
    mockServer.failure = null
    await mount()
    await run(() => sales.handleResumePendingOrder('order_1'))
  })
  afterEach(() => { unmount() })

  it('cobra enviando la orden y la versión que se leyó', async () => {
    expect(cart()).toEqual(['A'])
    await run(() => sales.handleSubmit())
    expect(mockServer.sent).toHaveLength(1)
    expect(mockServer.sent[0]).toMatchObject({ pendingSaleId: 'order_1', expectedPendingSaleVersion: 3 })
  })

  it('ya cobrada: conserva el carrito, muestra la venta y reintentar o guardar en espera no envía nada', async () => {
    await run(() => sales.handleSubmit())
    expect(sales.pendingOrderIssue).toMatchObject({ kind: 'CHARGED', saleReference: 'T-9' })
    expect(cart()).toEqual(['A'])
    await run(() => sales.handleSubmit())
    await run(() => sales.handleSavePendingOrder())
    expect([mockServer.sent.length, mockServer.saved.length]).toEqual([1, 0])
    expect(notices.at(-1)).toMatchObject({ title: 'Orden ya cobrada', description: expect.stringContaining('T-9') })
  })

  it('ya cobrada y se recarga la página: el bloqueo sigue y solo «venta nueva» permite cobrar, sin la orden', async () => {
    await run(() => sales.handleSubmit())
    unmount()
    await mount()
    expect([cart(), sales.activePendingOrderId, sales.pendingOrderIssue?.kind]).toEqual([['A'], 'order_1', 'CHARGED'])
    await run(() => sales.handleSubmit())
    expect(mockServer.sent).toHaveLength(1)

    await run(() => sales.handleConvertToNewSale())
    expect([cart(), sales.activePendingOrderId, sales.pendingOrderIssue]).toEqual([['A'], null, null])
    await run(() => sales.handleSubmit())
    expect(mockServer.sent).toHaveLength(2)
    expect(mockServer.sent[1]).not.toHaveProperty('pendingSaleId')
    expect(mockServer.sent[1]).not.toHaveProperty('expectedPendingSaleVersion')
  })

  it('ya cobrada: vaciar deja el carrito y el vínculo limpios, también tras recargar', async () => {
    await run(() => sales.handleSubmit())
    await run(() => sales.handleDiscardChargedCart())
    expect([cart(), sales.activePendingOrderId, sales.pendingOrderIssue, storage.size]).toEqual([[], null, null, 0])
    unmount()
    await mount()
    expect([cart(), sales.activePendingOrderId]).toEqual([[], null])
  })

  it('una orden retomada sigue vinculada al recargar; vaciar el carrito a mano la desvincula', async () => {
    unmount()
    await mount()
    expect(sales.activePendingOrderId).toBe('order_1')
    await run(() => sales.handleSubmit())
    expect(mockServer.sent[0]).toMatchObject({ pendingSaleId: 'order_1', expectedPendingSaleVersion: 3 })
    await run(() => sales.dispatch({ type: 'REMOVE_ALL_PRODUCTS' } as never))
    expect([sales.activePendingOrderId, sales.pendingOrderIssue, storage.size]).toEqual([null, null, 0])
  })

  it('cobrar una mesa reemplazando el carrito suelta la orden: la venta lleva solo la mesa', async () => {
    unmount()
    await mount()
    expect(sales.activePendingOrderId).toBe('order_1')
    const items = [{ itemId: 'i1', pId: 'M', productName: 'Mesa', quantity: 1, unitPrice: '20000', status: 'ACTIVE', extras: [], optionals: [], comment: null }]
    await run(() => sales.handleLoadTableSession({ sessionId: 'tab-3', tableId: 'mesa-3', version: 1, items: items as never }, true))
    expect([cart(), sales.activePendingOrderId, storage.size]).toEqual([['M'], null, 0])
    await run(() => sales.handleSubmit())
    expect(mockServer.sent).toHaveLength(1)
    expect(mockServer.sent[0]).toMatchObject({ tableSessionId: 'tab-3' })
    expect(mockServer.sent[0]).not.toHaveProperty('pendingSaleId')
  })

  it('cambiada en otro equipo: no reintenta; al actualizar reemplaza el carrito y cobra con la versión nueva', async () => {
    mockServer.sale = changed
    await run(() => sales.handleSubmit())
    expect(sales.pendingOrderIssue?.kind).toBe('CHANGED')
    await run(() => sales.handleSubmit())
    expect(mockServer.sent).toHaveLength(1)
    mockServer.orders = [order(5, [product('A', 10000), product('B', 4000)])]
    await run(() => sales.handleReloadPendingOrder())
    expect([cart(), sales.pendingOrderIssue]).toEqual([['A', 'B'], null])
    await run(() => sales.handleSubmit())
    expect(mockServer.sent[1]).toMatchObject({ pendingSaleId: 'order_1', expectedPendingSaleVersion: 5 })
  })

  it('la lista trae una versión más nueva: avisa y bloquea antes de enviar la venta', async () => {
    mockServer.orders = [order(4)]
    await run(() => sales.setValues({ ...sales.values, comment: 'x' }))
    expect(sales.pendingOrderIssue?.kind).toBe('CHANGED')
    await run(() => sales.handleSubmit())
    expect(mockServer.sent).toHaveLength(0)
  })

  it('H16: si se pierde la respuesta avisa que pudo quedar registrada y el reintento lleva la misma referencia', async () => {
    notices.length = 0
    mockServer.failure = { message: 'Failed to fetch', networkError: new TypeError('Failed to fetch'), graphQLErrors: [] }
    await run(() => sales.handleSubmit())
    expect(notices).toHaveLength(1)
    expect(notices[0]).toMatchObject({ title: 'No sabemos si la venta quedó registrada', backgroundColor: 'warning' })
    expect(notices[0].description).toContain(String(mockServer.sent[0].pCodeRef))
    expect(cart()).toEqual(['A'])
    await run(() => sales.handleSubmit())
    expect(mockServer.sent[1].pCodeRef).toBe(mockServer.sent[0].pCodeRef)
  })

  it('H16: un rechazo del servidor muestra su motivo, no la duda', async () => {
    notices.length = 0
    mockServer.failure = { message: 'Sin permiso', networkError: null, graphQLErrors: [{ message: 'Sin permiso' }] }
    await run(() => sales.handleSubmit())
    expect(notices).toEqual([{ title: 'Lo sentimos', backgroundColor: 'error', description: 'Sin permiso' }])
  })

  it('cancelada en otro equipo: se desvincula y el siguiente cobro es una venta nueva', async () => {
    mockServer.sale = cancelled
    await run(() => sales.handleSubmit())
    expect([cart(), sales.activePendingOrderId, sales.pendingOrderIssue]).toEqual([['A'], null, null])
    await run(() => sales.handleSubmit())
    expect(mockServer.sent[1]).not.toHaveProperty('pendingSaleId')
  })

  it('cambiar la referencia desde aquí no cuenta como cambio ajeno; volver a espera guarda sobre la versión leída', async () => {
    await run(() => sales.updatePendingOrder('order_1', { reference: 'Mesa 4' } as never))
    mockServer.orders = [order(4)]
    await run(() => sales.setValues({ ...sales.values, comment: 'y' }))
    expect(sales.pendingOrderIssue).toBeNull()
    await run(() => sales.handleSavePendingOrder())
    expect(mockServer.saved.at(-1)).toEqual({ kind: 'update', version: 4 })
    expect([cart(), sales.activePendingOrderId]).toEqual([[], null])
  })

  it.each([['sin descuento', 0], ['con descuento del 15 %', 15], ['con descuento del 33,33 %', 33.33]])('%s, el total guardado es la suma de las líneas que el servidor vuelve a sumar', async (_name, percent) => {
    const extra = { exPid: 'e1', extraName: 'Queso', quantity: 2, extraPrice: 1500, newExtraPrice: 3000, state: 1 }
    await run(() => sales.dispatch({ type: 'REMOVE_ALL_PRODUCTS' } as never))
    mockServer.orders = [order(3, [{ ...product('A', 10000), dataExtra: [extra] as never }, product('B', 3333)])]
    await run(() => sales.handleResumePendingOrder('order_1'))
    if (percent) await run(() => sales.dispatch({ type: 'APPLY_DISCOUNT', payload: { type: 'PERCENT', value: percent } } as never))
    await run(() => sales.handleSavePendingOrder())
    const { products, total, taxAdded = '0' } = mockServer.payload as { products: Array<{ unitPrice: number, ProPrice: number, dataExtra: Array<{ quantity: number, newExtraPrice: number }> }>, total: number, taxAdded?: string }
    const net = products.reduce((sum, line) => sum + Number(line.ProPrice) + line.dataExtra.reduce((extras, item) => extras + (item.quantity > 0 ? Number(item.newExtraPrice) : 0), 0), 0)
    expect(products.map(line => line.unitPrice)).toEqual([10000, 3333])
    if (percent) expect(net).toBeLessThan(16333)
    else expect(net).toBe(16333)
    expect(Math.abs(total - net - Number(taxAdded))).toBeLessThanOrEqual(0.03)
  })

  it('si la orden desapareció de la lista, guardar en espera no crea una copia', async () => {
    mockServer.orders = []
    await run(() => sales.setValues({ ...sales.values, comment: 'z' }))
    await run(() => sales.handleSavePendingOrder())
    expect([mockServer.saved, cart()]).toEqual([[], ['A']])
  })

  it('un carrito abierto con la versión anterior recupera su orden una sola vez', async () => {
    unmount()
    const saved = JSON.parse(mockCookies.get('cart') ?? '{}')
    delete saved.pendingLink
    mockCookies.set('cart', JSON.stringify(saved))
    storage.set('pos:waitlist-link:s1', JSON.stringify({ orderId: 'order_1', version: 3, issue: null }))
    await mount()
    expect([cart(), sales.activePendingOrderId, storage.size]).toEqual([['A'], 'order_1', 0])
    await run(() => sales.handleSubmit())
    expect(mockServer.sent[0]).toMatchObject({ pendingSaleId: 'order_1', expectedPendingSaleVersion: 3 })
  })
})
