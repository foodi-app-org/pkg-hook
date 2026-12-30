import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals'
import { act, createElement } from 'react'

import type { WalletCheckout } from '../useWalletPayments'

/**
 * Cobro con QR verificado desde la caja. Lo único que decide si hubo dinero es el servidor simulado: una venta con QR
 * vivo o pagado no se puede volver a cobrar, y un intento sin respuesta nunca se da por no cobrado.
 */
type Notice = { title: string, description: string }
const previousWalletFlag = process.env.NEXT_PUBLIC_WALLET_PAYMENTS_ENABLED
const mockServer = {
  checkouts: new Map<string, WalletCheckout>(),
  /** LOST: se crea y la respuesta no llega. DOWN: tampoco se puede consultar después. REJECT: no se crea. */
  start: 'OK' as 'OK' | 'LOST' | 'DOWN' | 'REJECT',
  down: false,
  /** Detiene la respuesta para que algo pase mientras se pide el QR. */
  wait: null as Promise<void> | null,
  started: [] as string[],
  sales: [] as Array<Record<string, unknown>>,
  modes: [] as unknown[],
  /** Modalidades que ofrece el comercio. */
  verified: true,
  manualQr: false,
  manual: [] as string[],
  /** La venta sin QR se confirma en vez de quedar sin respuesta útil. */
  confirm: false,
  kind: 'DIGITAL_WALLET',
  actor: 'ana'
}
type MockOperation = { definitions: Array<{ name?: { value: string } }> }
const mockNoop = () => undefined
const mockCookies = new Map<string, string>()
const mockCheckout = (saleReference: string, change: Partial<WalletCheckout> = {}): WalletCheckout => ({
  id: `c-${saleReference}`, saleReference, mode: 'VERIFIED', status: 'OPEN', saleTotalMinor: '1000000', walletTotalMinor: '1000000', receivedMinor: '0', outstandingMinor: '1000000', saleId: null, problem: null,
  environment: 'QA', createdAt: '', attempt: null, attempts: [], receipts: [], ...change
})

jest.mock('../../cookies', () => ({ Cookies: {
  get: (key: string) => mockCookies.get(key), set: (key: string, value: unknown) => { mockCookies.set(key, String(value)) }, remove: (key: string) => { mockCookies.delete(key) }
} }))
jest.mock('@apollo/client', () => {
  const nameOf = (document: MockOperation): string => document.definitions[0]?.name?.value ?? ''
  const client = {
    query: async ({ query, variables }: { query: MockOperation, variables?: { id?: string, saleReference?: string } }) => {
      if (nameOf(query) === 'WalletCheckout') {
        if (mockServer.down) throw new Error('sin red')
        return { data: { walletCheckout: [...mockServer.checkouts.values()].find(item => item.id === variables?.id || item.saleReference === variables?.saleReference) ?? null } }
      }
      return { data: { getSalePaymentEvidence: [] } }
    },
    mutate: async ({ mutation, variables }: { mutation: MockOperation, variables: { sale: { pCodeRef: string }, mode?: string } }) => {
      if (nameOf(mutation) !== 'StartWalletCheckout') return { data: {} }
      const reference = variables.sale.pCodeRef
      mockServer.started.push(reference)
      mockServer.sales.push(variables.sale)
      mockServer.modes.push(variables.mode)
      await mockServer.wait
      if (mockServer.start === 'REJECT') throw Object.assign(new Error('no'), { graphQLErrors: [{ message: 'Caja cerrada', extensions: { code: 'CASH' } }] })
      mockServer.checkouts.set(reference, mockCheckout(reference))
      if (mockServer.start === 'DOWN') mockServer.down = true
      if (mockServer.start !== 'OK') throw new Error('sin red')
      return { data: { startWalletCheckout: mockServer.checkouts.get(reference) } }
    },
    subscribe: () => ({ subscribe: () => ({ unsubscribe: mockNoop }) }), cache: { modify: mockNoop, evict: mockNoop, gc: mockNoop, identify: mockNoop }, refetchQueries: async () => []
  }
  const base = { loading: false, error: undefined, refetch: async () => ({}), fetchMore: async () => ({}), subscribeToMore: () => mockNoop }
  return {
    ...(jest.requireActual('@apollo/client') as object),
    useQuery: (document: MockOperation) => ({ ...base, data: nameOf(document) === 'WalletPaymentSetup' ? { walletPaymentSetup: { enabled: mockServer.verified, payId: 'nequi', manual: mockServer.manualQr ? { active: true, payId: 'nequi', qrValue: 'QR' } : null } } : undefined }),
    useLazyQuery: () => [async () => ({ data: {} }), { data: undefined, loading: false }],
    useSubscription: () => ({ data: undefined }),
    useApolloClient: () => client,
    useMutation: () => [async ({ variables }: { variables: { pCodeRef?: string } }) => {
      if (variables.pCodeRef) mockServer.manual.push(variables.pCodeRef)
      if (mockServer.confirm) return { data: { registerSalesStore: { success: true, message: '', data: { pCodeRef: variables.pCodeRef, idStore: 's1' } } } }
      return { data: { registerSalesStore: { success: false, message: 'verifica el pago original' } } }
    }, { loading: false }]
  }
})
jest.mock('../useManageQueryParams', () => ({ useManageQueryParams: () => ({ handleQuery: mockNoop }) }))
jest.mock('../useLogout', () => ({ useLogout: () => ({ onClickLogout: mockNoop }) }))
jest.mock('../useStore', () => ({ useStore: () => [{ idStore: 's1', createdAt: '2026-01-01' }, { loading: false }] }))
jest.mock('../usePaymentMethod/useGetAllPaymentMethods', () => ({ useGetAllPaymentMethods: () => ({ data: [{ payId: 'nequi', name: 'Nequi' }, { payId: 'card', name: 'Tarjeta' }] }) }))
jest.mock('../useCashManagement', () => ({
  ...(jest.requireActual('../useCashManagement') as object),
  useCashPOS: () => ({
    enabled: true, known: true, blocking: '', refresh: async () => undefined, registers: [], registerId: 'r1',
    access: { storeId: 's1', actorId: mockServer.actor, canRead: true }, session: { id: `caja-${mockServer.actor}`, status: 'OPEN', openedBy: mockServer.actor },
    methods: [{ payId: 'nequi', name: 'Nequi', state: 'active', financialKind: mockServer.kind }, { payId: 'card', name: 'Tarjeta', state: 'active', financialKind: 'CARD' }]
  }),
  useCashSessionPaymentPolicy: () => ({ loading: false, error: null, policy: { sessionId: `caja-${mockServer.actor}`, configured: true, methodIds: ['nequi', 'card'] } })
}))
jest.mock('../useDeliveryCheckout', () => ({
  ...(jest.requireActual('../useDeliveryCheckout') as object),
  useDeliveryCheckout: ({ net }: { net: number }) => ({
    ready: true, input: { methodId: 'none' }, posCharge: 0, blockingMessage: '', reset: mockNoop, restore: mockNoop, draft: {}, methods: [],
    totals: { merchandiseNet: String(net), posCharge: '0', checkoutTotal: String(net) }, quote: null
  })
}))

const product = (pId: string) => ({ pId, pName: pId, ProQuantity: 1, unitPrice: 10000, ProPrice: 10000, ProductPrice: 10000, dataExtra: [], dataOptional: [], free: false })
const cartState = (...ids: string[]) => ({ type: 'RESTORE_PENDING_ORDER', payload: { products: ids.map(product), discountType: 'PERCENT', discountPercent: 0, discountAmount: 0 } }) as never

const SESSION = 'pos:pending-cash-sale:s1'
const memory = (onChange: (key: string, newValue: string | null) => void = () => undefined) => {
  const values = new Map<string, string>()
  const limits = { full: false, blocked: false }
  return {
    values, limits, get length () { return values.size }, key: (index: number) => [...values.keys()][index] ?? null, getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { if (limits.full) throw new Error('QuotaExceededError'); if (values.get(key) !== value) { values.set(key, value); onChange(key, value) } },
    removeItem: (key: string) => { if (limits.blocked) throw new Error('SecurityError'); if (values.delete(key)) onChange(key, null) }
  }
}

describe('useSales: cobro con QR verificado', () => {
  type Sales = ReturnType<typeof import('./index').useSales>
  type Session = ReturnType<typeof memory>
  type Tab = { sales: () => Sales, session: Session, close: () => void, render: () => void }
  type Change = { key: string, newValue: string | null, from: Session }
  const notices: Notice[] = []
  const success = jest.fn()
  let open: Tab[] = []
  let current: Session
  let local: Session
  let changes: Change[] = []
  let listeners: Array<{ session: Session, listener: (event: { key: string, newValue: string | null }) => void }> = []

  const enter = (session: Session) => { current = session; Object.assign(globalThis, { sessionStorage: session }) }
  const run = async (tab: Tab, work: () => unknown): Promise<void> => { enter(tab.session); await act(async () => { await work() }) }
  /** El navegador avisa a las demás pestañas, nunca a la que escribió. */
  const deliver = async (): Promise<void> => {
    for (const { key, newValue, from } of changes.splice(0)) {
      for (const { session, listener } of [...listeners]) if (session !== from) { enter(session); await act(async () => { listener({ key, newValue }) }) }
    }
  }
  const poll = async (tab: Tab): Promise<void> => { await run(tab, async () => { await jest.advanceTimersByTimeAsync(2600) }) }
  const container = () => Object.assign(new EventTarget(), {
    nodeType: 1, nodeName: 'DIV', tagName: 'DIV', namespaceURI: 'http://www.w3.org/1999/xhtml', textContent: '', firstChild: null,
    ownerDocument: Object.assign(new EventTarget(), { nodeType: 9, activeElement: null, body: null })
  })
  const mount = async (session: Session = memory()): Promise<Tab> => {
    enter(session)
    const { useSales } = await import('./index')
    const { createRoot } = await import('react-dom/client') as unknown as { createRoot: (node: unknown) => { render: (node: unknown) => void, unmount: () => void } }
    let sales: Sales
    const Probe = () => {
      sales = useSales({ sendNotification: (notice: Notice) => { notices.push(notice) }, onSaleSuccess: success, cashManagementEnabled: true, deliveryCheckoutEnabled: true } as never)
      return null
    }
    const root = createRoot(container())
    const render = () => { root.render(createElement(Probe)) }
    await act(async () => { render() })
    const opened: Tab = { sales: () => sales, session, render, close: () => { act(() => { root.unmount() }); open = open.filter(item => item !== opened) } }
    open.push(opened)
    return opened
  }
  const ids = (from: Tab) => (from.sales().data.PRODUCT as Array<{ pId: string }>).map(line => line.pId)
  const fill = async (tab: Tab, ...cart: string[]) => {
    await run(tab, () => { tab.sales().dispatch(cartState(...cart)) })
    await run(tab, () => { tab.sales().dispatch({ type: 'PAYMENT_METHOD', payload: 'nequi' } as never) })
  }
  const submit = async (tab: Tab) => { await run(tab, () => tab.sales().handleSubmit()) }
  const charge = async (tab: Tab, ...cart: string[]): Promise<string> => { await fill(tab, ...cart); await submit(tab); return mockServer.started.at(-1) ?? '' }
  const pay = (reference: string) => { mockServer.checkouts.set(reference, mockCheckout(reference, { status: 'COMPLETED', outstandingMinor: '0', receivedMinor: '1000000', saleId: 'v1', saleTotalMinor: '1234500' })) }
  const operator = async (tab: Tab, actor: string) => { mockServer.actor = actor; await run(tab, tab.render) }

  beforeEach(() => {
    process.env.NEXT_PUBLIC_WALLET_PAYMENTS_ENABLED = 'true'
    jest.useFakeTimers()
    changes = []; listeners = []
    local = memory((key, newValue) => { changes.push({ key, newValue, from: current }) })
    Object.assign(globalThis, {
      IS_REACT_ACT_ENVIRONMENT: true, window: globalThis, HTMLIFrameElement: class {}, location: { hostname: 'localhost' }, localStorage: local,
      addEventListener: (type: string, listener: (typeof listeners)[number]['listener']) => { if (type === 'storage') listeners.push({ session: current, listener }) },
      removeEventListener: (_type: string, listener: unknown) => { listeners = listeners.filter(item => item.listener !== listener) }
    })
    process.env.NEXT_LOCAL_SALES_STORE = 'cart'
    mockCookies.clear(); mockServer.checkouts.clear(); success.mockClear(); notices.length = 0
    Object.assign(mockServer, { verified: true, manualQr: false, start: 'OK', down: false, wait: null, started: [], sales: [], manual: [], confirm: false, kind: 'DIGITAL_WALLET', actor: 'ana' })
  })
  afterEach(() => {
    [...open].forEach(item => { item.close() })
    jest.useRealTimers()
    if (previousWalletFlag === undefined) delete process.env.NEXT_PUBLIC_WALLET_PAYMENTS_ENABLED
    else process.env.NEXT_PUBLIC_WALLET_PAYMENTS_ENABLED = previousWalletFlag
  })

  it('sin habilitación QR la caja no ofrece modalidades ni consulta el módulo', async () => {
    process.env.NEXT_PUBLIC_WALLET_PAYMENTS_ENABLED = 'false'
    const tab = await mount()
    expect(tab.sales().walletModes).toEqual([])
    expect(tab.sales().walletSetup).toBeNull()
    expect(mockServer.started).toEqual([])
  })

  it('genera el QR, no toca el carrito y al confirmarse entrega el total del cobro', async () => {
    const tab = await mount()
    const reference = await charge(tab, 'A')
    expect([mockServer.started, mockServer.manual, ids(tab), tab.sales().walletCheckout?.status]).toEqual([[reference], [], ['A'], 'OPEN'])
    await submit(tab)
    expect(mockServer.started).toHaveLength(1)
    pay(reference)
    await poll(tab)
    expect(ids(tab)).toEqual([])
    expect(success).toHaveBeenCalledWith({ code: reference, saleTotalMinor: '1234500' })
    expect([local.values.size, tab.session.values.has(SESSION)]).toEqual([0, false])
  })

  it('una parte con otro medio: el QR es por el resto, viaja en el intento y no pasa a la venta siguiente', async () => {
    const tab = await mount()
    await fill(tab, 'A')
    expect(tab.sales().splitPayment.options.map(({ payId }) => payId)).toEqual(['card'])
    await run(tab, () => { tab.sales().splitPayment.choose({ payId: 'card', amount: '10000' }) })
    await submit(tab)
    expect([mockServer.started, tab.sales().splitPayment.issue]).toEqual([[], expect.stringContaining('menor que el total')])
    await run(tab, () => { tab.sales().splitPayment.choose({ payId: 'card', amount: '4000' }) })
    await submit(tab)
    expect(mockServer.sales[0]).toMatchObject({ payId: 'nequi', paymentInputs: [{ methodId: 'nequi', amountApplied: '6000.00' }, { methodId: 'card', amountApplied: '4000.00' }] })
    expect(mockServer.sales[0]).not.toHaveProperty('paymentInput')
    expect(JSON.parse(tab.session.values.get(SESSION) ?? '')).toMatchObject({ amountMinor: '600000', split: { payId: 'card', amountMinor: '400000' } })
    pay(mockServer.started[0])
    await poll(tab)
    expect([ids(tab), tab.sales().splitPayment.amount]).toEqual([[], ''])
  })

  it('sin respuesta del servidor conserva el cobro, no deja cobrar otra vez y lo encuentra al volver la red', async () => {
    const tab = await mount()
    mockServer.start = 'DOWN'
    const reference = await charge(tab, 'A')
    expect(notices.at(-1)?.title).toBe('Cobro pendiente de verificar')
    await submit(tab)
    await run(tab, async () => { await expect(tab.sales().resolvePendingCashReference()).rejects.toThrow() })
    expect([mockServer.started, tab.sales().pendingCashReference, tab.sales().canDiscardPendingCash]).toEqual([[reference], reference, false])
    mockServer.down = false
    await poll(tab)
    expect(tab.sales().walletCheckout?.saleReference).toBe(reference)
  })

  it('un rechazo comprobado libera la caja y conserva el carrito', async () => {
    const tab = await mount()
    mockServer.start = 'REJECT'
    await charge(tab, 'A')
    expect([ids(tab), tab.sales().pendingCashReference, local.values.size]).toEqual([['A'], '', 0])
    expect(notices.at(-1)).toMatchObject({ title: 'No se generó el QR', description: 'Caja cerrada' })
  })

  it('cerrar la aplicación y volver con el mismo carrito retoma el cobro; pagado mientras tanto, cierra la venta', async () => {
    const before = await mount()
    const reference = await charge(before, 'A')
    before.close()
    const after = await mount()
    expect([ids(after), after.sales().pendingCashReference, after.sales().walletCheckout?.status]).toEqual([['A'], reference, 'OPEN'])
    pay(reference)
    after.close()
    const last = await mount()
    expect([ids(last), last.sales().pendingCashReference]).toEqual([[], ''])
    expect(success).toHaveBeenCalledTimes(1)
  })

  it('si reclasifican el medio, verificar encuentra el QR y nunca dice que no hubo cobro', async () => {
    mockServer.kind = 'OTHER'
    const tab = await mount()
    mockServer.start = 'DOWN'
    const reference = await charge(tab, 'A')
    mockServer.down = false
    expect(JSON.parse(tab.session.values.get(SESSION) ?? '')).toMatchObject({ kind: 'OTHER', wallet: true })
    await run(tab, async () => { await expect(tab.sales().resolvePendingCashReference()).resolves.toBe(reference) })
    expect([tab.sales().canDiscardPendingCash, tab.sales().walletCheckout?.saleReference]).toEqual([false, reference])
  })

  it('descartar vuelve a buscar el QR aunque antes no apareciera', async () => {
    mockServer.kind = 'OTHER'
    const tab = await mount()
    mockServer.start = 'DOWN'
    const reference = await charge(tab, 'A')
    const created = mockServer.checkouts.get(reference)!
    mockServer.down = false
    mockServer.checkouts.clear()
    await run(tab, async () => { await expect(tab.sales().resolvePendingCashReference()).rejects.toThrow('No se registró ningún cobro') })
    mockServer.checkouts.set(reference, created)
    await run(tab, async () => { await expect(tab.sales().discardPendingCashReference()).rejects.toThrow('cobro con QR abierto') })
    expect(tab.sales().pendingCashReference).toBe(reference)
  })

  it('otro operador en la misma pestaña: su caja queda libre, no puede cobrar ese carrito y el QR vuelve con su dueño', async () => {
    const tab = await mount()
    const reference = await charge(tab, 'A')
    await operator(tab, 'beto')
    expect([tab.sales().pendingCashReference, tab.session.values.has(SESSION)]).toEqual(['', false])
    await submit(tab)
    expect(notices.at(-1)?.title).toBe('Este carrito tiene un QR de otro operador')
    expect(mockServer.started).toEqual([reference])
    await operator(tab, 'ana')
    expect(tab.sales().pendingCashReference).toBe(reference)
    await operator(tab, 'beto')
    await run(tab, () => { tab.sales().dispatch({ type: 'REMOVE_ALL_PRODUCTS' } as never) })
    const other = await charge(tab, 'A')
    expect([mockServer.started, tab.sales().pendingCashReference]).toEqual([[reference, other], other])
  })

  it('cambiar de operador mientras se pide el QR no libera ni ensucia la caja del otro', async () => {
    const tab = await mount()
    await fill(tab, 'A')
    let answer: () => void = mockNoop
    mockServer.wait = new Promise(resolve => { answer = resolve })
    mockServer.start = 'REJECT'
    let submitted: unknown
    await run(tab, () => { submitted = tab.sales().handleSubmit() })
    await operator(tab, 'beto')
    expect([local.values.size, tab.sales().pendingCashReference]).toEqual([1, ''])
    await run(tab, async () => { answer(); await submitted })
    expect([local.values.size, ids(tab), notices.length]).toEqual([0, ['A'], 0])
  })

  it('un cobro que no es de QR sigue bloqueando a otro operador', async () => {
    const tab = await mount()
    await run(tab, () => { tab.sales().dispatch(cartState('A')) })
    await run(tab, () => { tab.sales().dispatch({ type: 'PAYMENT_METHOD', payload: 'card' } as never) })
    await run(tab, () => { tab.sales().confirmCurrentPayment(true) })
    await submit(tab)
    const [reference] = mockServer.manual
    const marker = tab.session.values.get(SESSION)
    expect(JSON.parse(marker ?? '')).toMatchObject({ reference, kind: 'CARD' })
    expect(marker).not.toContain('"cart"')
    await operator(tab, 'beto')
    expect([tab.sales().pendingCashReference, tab.session.values.get(SESSION)]).toEqual([reference, marker])
  })

  it('dos pestañas: cada QR conserva su copia y la pestaña con otro carrito o vacía sigue libre', async () => {
    const [one, two, empty] = [await mount(), await mount(), await mount()]
    await fill(two, 'B')
    const first = await charge(one, 'A')
    await deliver()
    expect([two.sales().pendingCashReference, empty.sales().pendingCashReference]).toEqual(['', ''])
    const second = await charge(two, 'B')
    await deliver()
    expect([...local.values.keys()]).toEqual([`pos:pending-wallet-sale:s1:ana:${first}`, `pos:pending-wallet-sale:s1:ana:${second}`])
    pay(second)
    await poll(two)
    expect([...local.values.keys()]).toEqual([`pos:pending-wallet-sale:s1:ana:${first}`])
    expect([ids(one), one.sales().pendingCashReference]).toEqual([['A'], first])
  })

  it('dos pestañas con carritos iguales de clientes distintos: dos cobros, ninguno bloquea al otro', async () => {
    const [one, two] = [await mount(), await mount()]
    await fill(two, 'A')
    const first = await charge(one, 'A')
    await deliver()
    expect(two.sales().pendingCashReference).toBe('')
    await submit(two)
    expect(mockServer.started).toHaveLength(2)
    expect(mockServer.started[1]).not.toBe(first)
    pay(first)
    await poll(one)
    expect([ids(one), ids(two), success.mock.calls.length]).toEqual([[], ['A'], 1])
  })

  it('la adopción se suelta si la otra pestaña comprueba que no hubo cobro, y se conserva si no se sabe', async () => {
    const one = await mount()
    const reference = await charge(one, 'A')
    // La segunda abre con el carrito guardado: es la misma venta.
    const two = await mount()
    expect(two.sales().pendingCashReference).toBe(reference)
    changes = []
    const key = `pos:pending-wallet-sale:s1:ana:${reference}`
    const dropped = { key, newValue: null, from: one.session }
    local.values.delete(key)
    mockServer.down = true
    changes = [dropped]
    await deliver()
    expect(two.sales().pendingCashReference).not.toBe('')
    mockServer.down = false
    mockServer.checkouts.delete(reference)
    changes = [dropped]
    await deliver()
    expect([two.sales().pendingCashReference, ids(two)]).toEqual(['', ['A']])
  })

  it('la misma venta en otra pestaña no se cobra con otro medio', async () => {
    const one = await mount()
    const reference = await charge(one, 'A')
    const two = await mount()
    await run(two, () => { two.sales().dispatch({ type: 'PAYMENT_METHOD', payload: 'card' } as never) })
    await submit(two)
    expect([mockServer.manual, mockServer.started, two.sales().pendingCashReference]).toEqual([[], [reference], reference])
  })

  it('armar después un carrito igual es otra venta y se puede cobrar', async () => {
    const one = await mount()
    const reference = await charge(one, 'A')
    one.close()
    mockCookies.clear()
    const two = await mount()
    pay(reference)
    await fill(two, 'A')
    await submit(two)
    expect(mockServer.started).toHaveLength(2)
    expect([ids(two), success.mock.calls.length]).toEqual([['A'], 0])
  })

  it('QR recuperado con otro carrito en pantalla: se da por cobrado sin tocarlo', async () => {
    const one = await mount()
    const reference = await charge(one, 'A')
    const marker = one.session.values.get(SESSION) ?? ''
    one.close()
    const session = memory()
    session.values.set(SESSION, marker)
    mockCookies.set('cart', JSON.stringify({ PRODUCT: [product('B')], counter: 1 }))
    const two = await mount(session)
    pay(reference)
    await poll(two)
    expect([ids(two), two.sales().pendingCashReference, success.mock.calls.length]).toEqual([['B'], '', 0])
    expect(notices.at(-1)).toMatchObject({ title: 'Pago recibido', saleReference: reference })
  })

  it('el dueño vuelve cuando otro ya vendió lo mismo: el QR viejo pagado no cierra la venta nueva', async () => {
    const tab = await mount()
    const reference = await charge(tab, 'A')
    await operator(tab, 'beto')
    await run(tab, () => { tab.sales().dispatch({ type: 'REMOVE_ALL_PRODUCTS' } as never) })
    pay(reference)
    await fill(tab, 'A')
    await operator(tab, 'ana')
    await poll(tab)
    expect([ids(tab), tab.sales().pendingCashReference, success.mock.calls.length]).toEqual([['A'], '', 0])
  })

  it('el dueño vuelve con su carrito intacto: al pagarse se cierra solo', async () => {
    const tab = await mount()
    const reference = await charge(tab, 'A')
    await operator(tab, 'beto')
    await operator(tab, 'ana')
    pay(reference)
    await poll(tab)
    expect([ids(tab), success.mock.calls.length]).toEqual([[], 1])
  })

  it.each([['vuelto a armar', true], ['de otra orden igual, sin vaciar antes', false]])('recargar con un carrito igual %s no se da por pagado', async (_name, emptied) => {
    const before = await mount()
    const reference = await charge(before, 'A')
    await operator(before, 'beto')
    if (emptied) await run(before, () => { before.sales().dispatch({ type: 'REMOVE_ALL_PRODUCTS' } as never) })
    await fill(before, 'A')
    before.close()
    mockServer.actor = 'ana'
    pay(reference)
    const after = await mount()
    expect([ids(after), after.sales().pendingCashReference, success.mock.calls.length]).toEqual([['A'], '', 0])
  })

  it('con el almacenamiento bloqueado una venta sin QR confirmada no queda pendiente', async () => {
    const tab = await mount()
    await run(tab, () => { tab.sales().dispatch(cartState('A')) })
    await run(tab, () => { tab.sales().dispatch({ type: 'PAYMENT_METHOD', payload: 'card' } as never) })
    await run(tab, () => { tab.sales().confirmCurrentPayment(true) })
    mockServer.confirm = true
    local.limits.blocked = true
    await submit(tab)
    expect([ids(tab), tab.sales().pendingCashReference, success.mock.calls.length]).toEqual([[], '', 1])
    expect(notices.at(-1)?.title).toBe('Venta confirmada')
  })

  it.each(['localStorage', 'sessionStorage'])('%s lleno: no pide el QR, lo dice y la caja sigue libre', async (where) => {
    const tab = await mount()
    await fill(tab, 'A')
    const storage = where === 'localStorage' ? local : tab.session
    storage.limits.full = true
    await submit(tab)
    expect([mockServer.started, tab.sales().pendingCashReference, tab.session.values.has(SESSION), local.values.size]).toEqual([[], '', false, 0])
    expect(notices.at(-1)?.description).toContain('no se generó ningún QR')
    storage.limits.full = false
    await submit(tab)
    expect(mockServer.started).toHaveLength(1)
  })

  it('modalidad: el QR del comercio si es el único; con las dos decide quien cobra y sin elegir confirma el proveedor', async () => {
    const tab = await mount()
    mockServer.manualQr = true
    await fill(tab, 'A')
    expect([tab.sales().walletMode, tab.sales().walletModes]).toEqual(['VERIFIED', ['VERIFIED', 'MANUAL']])
    await run(tab, () => { tab.sales().setWalletMode('MANUAL') })
    await submit(tab)
    expect(mockServer.modes.at(-1)).toBe('MANUAL')
    mockServer.verified = false
    const only = await mount()
    await fill(only, 'B')
    expect(only.sales().walletModes).toEqual(['MANUAL'])
  })

  it('soltado con dinero: avisa sin mandar al cajero a una pantalla que no puede abrir', async () => {
    const tab = await mount()
    const reference = await charge(tab, 'A')
    mockServer.checkouts.set(reference, mockCheckout(reference, { status: 'REVIEW' }))
    await poll(tab)
    expect(ids(tab)).toEqual(['A'])
    expect(notices.at(-1)?.description).toContain('Avisa a quien administra las finanzas')
  })
})
