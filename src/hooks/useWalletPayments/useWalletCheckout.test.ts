import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals'
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'

import type { WalletCheckout } from './types'

/** El estado viene siempre del servidor: la caja nunca decide que un cobro terminó ni que no existió. */
type Reply = WalletCheckout | null | Error
const mockSetup = { refetch: 0, focus: [] as Array<() => void>, skips: [] as boolean[] }
const mockServer = { query: [] as Reply[], mutate: [] as Reply[], sent: [] as Array<{ name: string; variables: Record<string, unknown> }>, hold: null as Promise<void> | null }
const graphQLError = (message: string, code: string): Error => Object.assign(new Error(message), { graphQLErrors: [{ message, extensions: { code } }] })
const previousWalletFlag = process.env.NEXT_PUBLIC_WALLET_PAYMENTS_ENABLED

jest.mock('@apollo/client', () => {
  const nameOf = (document: { definitions: Array<{ name?: { value: string } }> }): string => document.definitions[0].name?.value ?? ''
  const client = {
    query: async ({ query, variables }: any) => {
      mockServer.sent.push({ name: nameOf(query), variables })
      await mockServer.hold
      const reply = mockServer.query.length > 1 ? mockServer.query.shift() : mockServer.query[0]
      if (reply instanceof Error) throw reply
      return { data: { walletCheckout: reply ?? null } }
    },
    mutate: async ({ mutation, variables }: any) => {
      mockServer.sent.push({ name: nameOf(mutation), variables })
      const reply = mockServer.mutate.shift()
      if (reply instanceof Error) throw reply
      return { data: { result: reply } }
    }
  }
  return { ...(jest.requireActual('@apollo/client') as object), useApolloClient: () => client, useQuery: (_query: unknown, options: { skip?: boolean }) => {
    mockSetup.skips.push(Boolean(options?.skip))
    return { data: { walletPaymentSetup: { enabled: true, payId: 'nequi' } }, refetch: async () => { mockSetup.refetch += 1 } }
  } }
})

const checkout = (change: Partial<WalletCheckout> = {}): WalletCheckout => ({
  id: 'c1', saleReference: 'T-1', mode: 'VERIFIED', status: 'OPEN', saleTotalMinor: '4580000', walletTotalMinor: '4580000', receivedMinor: '0', outstandingMinor: '4580000', saleId: null, problem: null,
  environment: 'QA', createdAt: '2026-12-28T00:00:00Z', attempt: null, attempts: [], receipts: [], ...change
})

const container = () => Object.assign(new EventTarget(), {
  nodeType: 1, nodeName: 'DIV', tagName: 'DIV', namespaceURI: 'http://www.w3.org/1999/xhtml', textContent: '', firstChild: null,
  ownerDocument: Object.assign(new EventTarget(), { nodeType: 9, activeElement: null, body: null })
}) as unknown as Element

describe('useWalletCheckout', () => {
  const { useWalletCheckout, WALLET_POLL_MS } = require('./useWalletCheckout') as typeof import('./useWalletCheckout')
  let root: Root
  let hook: ReturnType<typeof useWalletCheckout>
  const finished = jest.fn()
  const Probe = ({ reference }: { reference: string }) => { hook = useWalletCheckout({ skip: false, reference, onFinished: finished }); return null }
  const render = async (reference: string) => { await act(async () => { root.render(createElement(Probe, { reference })) }) }
  const tick = async () => { await act(async () => { await jest.advanceTimersByTimeAsync(WALLET_POLL_MS + 10) }) }

  beforeEach(() => {
    process.env.NEXT_PUBLIC_WALLET_PAYMENTS_ENABLED = 'true'
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true, window: globalThis, HTMLIFrameElement: class {}, addEventListener: (name: string, listener: () => void) => { if (name === 'focus') mockSetup.focus.push(listener) }, removeEventListener: () => undefined })
    jest.useFakeTimers()
    Object.assign(mockServer, { query: [null], mutate: [], sent: [], hold: null })
    mockSetup.skips = []
    finished.mockClear()
    root = createRoot(container())
  })
  afterEach(async () => {
    await act(async () => { root.unmount() })
    jest.useRealTimers()
    if (previousWalletFlag === undefined) delete process.env.NEXT_PUBLIC_WALLET_PAYMENTS_ENABLED
    else process.env.NEXT_PUBLIC_WALLET_PAYMENTS_ENABLED = previousWalletFlag
  })

  it('apagado no consulta ni recupera cobros aunque exista una referencia anterior', async () => {
    process.env.NEXT_PUBLIC_WALLET_PAYMENTS_ENABLED = 'false'
    await render('T-1')
    expect(hook.setup).toBeNull()
    expect(mockSetup.skips).toContain(true)
    expect(hook.checkout).toBeNull()
    expect(mockServer.sent).toEqual([])
    await expect(hook.recover('T-1')).rejects.toThrow('desactivados')
    expect(await hook.start({}, 'T-1')).toMatchObject({ kind: 'REJECTED' })
    expect(mockServer.sent).toEqual([])
  })

  it('sigue el cobro y avisa una sola vez cuando el servidor lo termina', async () => {
    await render('T-1')
    mockServer.mutate = [checkout()]
    mockServer.query = [checkout(), checkout({ status: 'COMPLETED', outstandingMinor: '0' })]
    await act(async () => { expect(await hook.start({ pCodeRef: 'T-1' }, 'T-1')).toEqual({ kind: 'STARTED' }) })
    await tick()
    expect(finished).not.toHaveBeenCalled()
    await tick(); await tick(); await tick()
    expect(finished).toHaveBeenCalledTimes(1)
    expect(finished).toHaveBeenCalledWith(expect.objectContaining({ status: 'COMPLETED' }))
    const polls = mockServer.sent.length
    await tick()
    expect(mockServer.sent).toHaveLength(polls)
  })

  it('tras recargar encuentra el cobro por la referencia; sin conexión no cambia lo que se ve', async () => {
    mockServer.query = [checkout(), new Error('sin red'), checkout({ receivedMinor: '2000000', outstandingMinor: '2580000' })]
    await render('T-1')
    expect(mockServer.sent[0]).toMatchObject({ name: 'WalletCheckout', variables: { saleReference: 'T-1' } })
    await tick()
    expect(hook.checkout).toMatchObject({ status: 'OPEN', receivedMinor: '0' })
    await tick()
    expect(hook.checkout).toMatchObject({ receivedMinor: '2000000' })
    await render('T-2')
    expect(hook.checkout).toBeNull()
  })

  it('el QR fijo se vuelve a leer antes de mostrarlo y al volver a la ventana', async () => {
    await render('T-1')
    mockSetup.refetch = 0
    mockServer.mutate = [checkout({ mode: 'MANUAL' }), checkout()]
    await act(async () => { await hook.start({}, 'T-1', undefined, 'MANUAL') })
    expect(mockSetup.refetch).toBe(1)
    await act(async () => { await hook.start({}, 'T-1') })
    expect(mockSetup.refetch).toBe(1)
    await act(async () => { mockSetup.focus.at(-1)?.() })
    expect(mockSetup.refetch).toBe(2)
  })

  it('una lectura que salió antes de una acción no pisa su resultado', async () => {
    mockServer.query = [checkout()]
    await render('T-1')
    mockServer.mutate = [checkout({ receivedMinor: '2000000' })]
    // La consulta periódica viaja mientras la acción responde.
    let reply: () => void = () => undefined
    mockServer.query = [new Proxy(checkout(), {})]
    mockServer.hold = new Promise<void>(resolve => { reply = resolve })
    await tick()
    await act(async () => { await hook.refresh() })
    await act(async () => { reply(); await Promise.resolve() })
    expect(hook.checkout).toMatchObject({ receivedMinor: '2000000' })
  })

  it('un rechazo solo es definitivo si el servidor confirma que no hay cobro', async () => {
    await render('T-1')
    const start = async () => { let result; await act(async () => { result = await hook.start({}, 'T-1') }); return result }
    const rejection = () => graphQLError('Sin existencias', 'WALLET_SALE_REJECTED')

    mockServer.mutate = [rejection()]; mockServer.query = [null]
    expect(await start()).toEqual({ kind: 'REJECTED', message: 'Sin existencias' })
    mockServer.mutate = [rejection()]; mockServer.query = [new Error('sin red')]
    expect(await start()).toMatchObject({ kind: 'UNKNOWN' })
    mockServer.mutate = [new Error('Failed to fetch')]; mockServer.query = [null]
    expect(await start()).toMatchObject({ kind: 'UNKNOWN' })
    mockServer.mutate = [rejection()]; mockServer.query = [checkout()]
    expect(await start()).toEqual({ kind: 'STARTED' })
  })

  it('confirmación manual: sin respuesta repite el mismo identificador; tras un rechazo, uno nuevo', async () => {
    await render('T-1')
    mockServer.query = [checkout({ mode: 'MANUAL' })]
    await render('T-1'); await tick()
    const confirm = async () => { await act(async () => { await hook.confirmManual({ received: '45800.00', reference: 'M1' }, 'caja-1') }) }
    const ids = () => mockServer.sent.filter(({ name }) => name === 'ConfirmWalletManualPayment').map(({ variables }) => (variables.input as { confirmationId: string }).confirmationId)

    mockServer.mutate = [new Error('Failed to fetch'), graphQLError('interno', 'WALLET_OPERATION_FAILED'), graphQLError('Ya se usó', 'WALLET_REFERENCE_USED'), checkout({ mode: 'MANUAL', outstandingMinor: '0' })]
    await confirm(); await confirm(); await confirm()
    expect(hook.error).toBe('Ya se usó')
    await confirm()
    const [first, second, third, fourth] = ids()
    expect(first).toMatch(/^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/)
    expect([second, third]).toEqual([first, first])
    expect(fourth).not.toBe(first)
  })

  it('si el abono quedó aunque se perdió la respuesta, el siguiente ingreso lleva otro identificador', async () => {
    mockServer.query = [checkout({ mode: 'MANUAL' }), checkout({ mode: 'MANUAL', receivedMinor: '2000000', outstandingMinor: '2580000' })]
    await render('T-1')
    mockServer.mutate = [new Error('Failed to fetch'), checkout({ mode: 'MANUAL' })]
    await act(async () => { await hook.confirmManual({ received: '20000.00', reference: '' }, 'caja-1') })
    expect(hook.error).not.toBe('')
    await tick(); await tick()
    expect(hook).toMatchObject({ checkout: { receivedMinor: '2000000' }, error: '' })
    await act(async () => { await hook.confirmManual({ received: '25800.00', reference: '' }, 'caja-1') })
    const ids = mockServer.sent.filter(({ name }) => name === 'ConfirmWalletManualPayment').map(({ variables }) => (variables.input as { confirmationId: string }).confirmationId)

    expect(new Set(ids).size).toBe(2)
  })

  it('no saber si hay cobro lanza; sin el módulo instalado, no hay', async () => {
    await render('')
    mockServer.query = [new Error('sin red')]
    await expect(hook.recover('T-1')).rejects.toThrow('sin red')
    mockServer.query = [graphQLError('no instalado', 'WALLET_DISABLED')]
    await expect(hook.recover('T-1')).resolves.toBe(false)
  })
})
