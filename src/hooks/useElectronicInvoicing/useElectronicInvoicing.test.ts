/** @jest-environment jsdom */
import { ApolloClient, ApolloLink, ApolloProvider, InMemoryCache, Observable, type Operation, useApolloClient } from '@apollo/client'
import { act, renderHook, waitFor } from '@testing-library/react'
import { GraphQLError } from 'graphql'
import React from 'react'

import { FISCAL_ATTENTION_POLL_MS, FISCAL_PAGE_SIZE, FISCAL_POLL_MS, useFiscalActions, useFiscalAttention, useFiscalDocument, useFiscalDocuments, useFiscalSaleState, useFiscalSetup, useReceivedFiscalDocument } from './index'

type Answer = Record<string, unknown> | Error | GraphQLError
/**
 * Cliente real, con la política de errores de la aplicación, y un servidor de mentira.
 * @param answer respuesta por operación.
 * @returns envoltorio y operaciones recibidas.
 */
const setup = (answer: (operation: Operation) => Answer | Promise<Answer>) => {
  const calls: Array<{ name: string, variables: Record<string, unknown> }> = []
  const link = new ApolloLink(operation => new Observable(observer => {
    calls.push({ name: operation.operationName, variables: operation.variables })
    void Promise.resolve(answer(operation)).then(reply => {
      if (reply instanceof GraphQLError) observer.next({ errors: [reply] })
      else if (reply instanceof Error) { observer.error(reply); return }
      else observer.next({ data: reply })
      observer.complete()
    })
  }))
  const client = new ApolloClient({ link, cache: new InMemoryCache({ addTypename: false }), defaultOptions: { watchQuery: { errorPolicy: 'all' }, query: { errorPolicy: 'all' }, mutate: { errorPolicy: 'all' } } })
  const wrapper = ({ children }: { children: React.ReactNode }): React.ReactElement => React.createElement(ApolloProvider, { client, children })
  return { calls, wrapper, count: (name: string) => calls.filter(call => call.name === name).length }
}
const party = { person: 'JURIDICA', documentCode: '31', documentNumber: '900373076', verificationDigit: '4', legalName: 'X', tradeName: null, responsibilities: ['R-99-PN'], taxScheme: '01', economicActivity: null, email: null, phone: null, address: null }
const setupReply = {
  fiscalSettings: { enabled: false, environment: 'TEST', activatedAt: null, defaultDocument: 'POS', courtesyPolicy: 'UNSET', issuer: party, softwareId: null, softwareName: null, manufacturerId: null, manufacturerName: null, testSetId: null, emailDelivery: false },
  fiscalReadiness: { ready: false, checks: [], certificate: null, simulated: false, mailConfigured: false }, fiscalRanges: []
}
const row = (index: number, status = 'ACCEPTED') => ({
  id: `d${index}`, docType: 'POS', environment: 'TEST', number: `E${index}`, code: 'c', status, contingency: false, saleId: 's', reference: 'V', payable: '1.00', taxes: '0.00', messages: [], statusCode: null, attempts: 1,
  nextAttemptAt: null, issuedAt: '2026-12-25T00:00:00.000Z', acceptedAt: null, reissuable: false, deliverable: false, versionUnconfirmed: false, cursor: `1:${index}`
})

describe('useFiscalSetup', () => {
  it('tras guardar vuelve a leer la configuración, y también si el servidor lo rechaza', async () => {
    const replies = [{ success: true, message: 'ok', code: null }, { success: false, message: 'Falta: PIN', code: 'NOT_READY' }]
    const server = setup(operation => operation.operationName === 'fiscalSetup' ? setupReply : { setFiscalEnabled: replies.shift() })
    const { result } = renderHook(() => useFiscalSetup(), { wrapper: server.wrapper })

    await waitFor(() => { expect(result.current.settings).not.toBeNull() })
    await act(async () => { expect(await result.current.setEnabled(true)).toMatchObject({ success: true }) })
    expect(server.count('fiscalSetup')).toBe(2)
    await act(async () => { expect(await result.current.setEnabled(true)).toEqual({ success: false, message: 'Falta: PIN', code: 'NOT_READY' }) })
    expect(server.count('fiscalSetup')).toBe(3)
  })

  it('un segundo clic con la primera en curso no llega al servidor', async () => {
    let release: (value: Answer) => void = () => undefined
    const server = setup(operation => operation.operationName === 'fiscalSetup' ? setupReply : new Promise<Answer>(resolve => { release = resolve }))
    const { result } = renderHook(() => useFiscalSetup(), { wrapper: server.wrapper })

    await waitFor(() => { expect(result.current.settings).not.toBeNull() })
    let first: Promise<unknown> = Promise.resolve()
    await act(async () => { first = result.current.setEnabled(true); await Promise.resolve() })
    await act(async () => { expect(await result.current.setEnabled(true)).toMatchObject({ success: false, code: 'BUSY' }) })
    await act(async () => { release({ setFiscalEnabled: { success: true, message: 'ok', code: null } }); await first })
    expect(server.count('setFiscalEnabled')).toBe(1)
    expect(result.current.saving).toBe(false)
  })

  it('distingue falta de permiso de falta de conexión', async () => {
    const replies: Answer[] = [new GraphQLError('No tienes permiso'), new Error('ECONNREFUSED')]
    const server = setup(() => replies.shift()!)
    const { result } = renderHook(() => useFiscalActions(), { wrapper: server.wrapper })

    await act(async () => { expect(await result.current.retryIntent('i')).toEqual({ success: false, message: 'No tienes permiso', code: 'DENIED' }) })
    await act(async () => { expect(await result.current.retryIntent('i')).toMatchObject({ success: false, code: 'NETWORK' }) })
  })

  it('un corte de red no se da por fallido: dice que no se sabe y relee el estado', async () => {
    const server = setup(operation => operation.operationName === 'fiscalSetup' ? setupReply : new Error('ECONNRESET'))
    const { result } = renderHook(() => useFiscalSetup(), { wrapper: server.wrapper })

    await waitFor(() => { expect(result.current.settings).not.toBeNull() })
    await act(async () => { expect(await result.current.setEnabled(true)).toEqual({ success: false, message: 'No se sabe si se completó. Revisa el estado antes de repetir.', code: 'NETWORK' }) })
    expect(server.count('fiscalSetup')).toBe(2)
    expect(result.current.settings).not.toBeNull()
  })
})

describe('entrega y credenciales', () => {
  it('el permiso y el archivo no quedan en caché, y el motivo del servidor llega a la pantalla', async () => {
    const server = setup(operation => operation.operationName === 'authorizeFiscalCredential'
      ? { authorizeFiscalCredential: { success: true, message: 'ok', grant: 'permiso' } }
      : operation.operationName === 'fiscalDocumentPackage' ? { fiscalDocumentPackage: { fileName: 'ad1.zip', content: 'UEs=' } } : new GraphQLError('Aún no tiene la validación de la DIAN'))
    const { result } = renderHook(() => ({ client: useApolloClient(), settings: useFiscalSetup({ skip: true }), document: useFiscalDocument('d1'), actions: useFiscalActions() }), { wrapper: server.wrapper })

    await act(async () => { expect(await result.current.settings.authorizeCredential()).toEqual({ success: true, message: 'ok', code: null, grant: 'permiso' }) })
    await act(async () => { expect(await result.current.document.loadPackage()).toEqual({ fileName: 'ad1.zip', content: 'UEs=' }) })
    expect(JSON.stringify(result.current.client.cache.extract())).not.toMatch(/permiso|UEs=/)
    await act(async () => { expect(await result.current.actions.sendDocument('d1', 'a@b.co')).toEqual({ success: false, message: 'Aún no tiene la validación de la DIAN', code: 'DENIED' }) })
    await act(async () => { await result.current.actions.sendDocument('d1') })
    const denied = setup(() => new GraphQLError('El documento aún no tiene la validación de la DIAN'))
    const { result: early } = renderHook(() => useFiscalDocument('d1'), { wrapper: denied.wrapper })
    await act(async () => { await expect(early.current.loadPackage()).rejects.toThrow('aún no tiene la validación') })
    expect(server.calls.filter(call => call.name === 'sendFiscalDocument').map(call => call.variables)).toEqual([{ id: 'd1', email: 'a@b.co' }, { id: 'd1' }])
  })
})

describe('useFiscalDocuments', () => {
  it('avanza y retrocede por cursor, y un filtro nuevo vuelve a la primera página', async () => {
    const all = Array.from({ length: FISCAL_PAGE_SIZE + 3 }, (_, index) => row(index))
    const server = setup(({ variables }) => {
      const start = variables.after ? all.findIndex(item => item.cursor === variables.after) + 1 : 0
      return { fiscalDocuments: all.slice(start, start + Number(variables.limit)) }
    })
    const { result, rerender } = renderHook(({ status }: { status: 'ACCEPTED' | null }) => useFiscalDocuments({ status }), { wrapper: server.wrapper, initialProps: { status: null } as { status: 'ACCEPTED' | null } })

    await waitFor(() => { expect(result.current.items).toHaveLength(FISCAL_PAGE_SIZE) })
    expect(result.current).toMatchObject({ hasNext: true, hasPrevious: false, page: 1 })
    act(() => { result.current.next() })
    await waitFor(() => { expect(result.current.items.map(item => item.id)).toEqual(['d20', 'd21', 'd22']) })
    expect(result.current).toMatchObject({ hasNext: false, hasPrevious: true, page: 2 })
    act(() => { result.current.next() })
    expect(result.current.page).toBe(2)
    act(() => { result.current.previous() })
    await waitFor(() => { expect(result.current.items[0]?.id).toBe('d0') })
    act(() => { result.current.next() })
    rerender({ status: 'ACCEPTED' })
    await waitFor(() => { expect(result.current).toMatchObject({ page: 1, hasPrevious: false }) })
  })
})

describe('useFiscalSaleState', () => {
  beforeEach(() => { jest.useFakeTimers() })
  afterEach(() => { jest.useRealTimers() })

  it('consulta mientras está en curso y se detiene con la respuesta definitiva', async () => {
    let status = 'UNCERTAIN'
    const server = setup(() => ({ fiscalSaleState: { enabled: true, intent: null, adjustments: [], documents: [row(1, status)] } }))
    const { result } = renderHook(() => useFiscalSaleState('V-1'), { wrapper: server.wrapper })

    await act(async () => { await jest.advanceTimersByTimeAsync(10) })
    expect(result.current.state?.documents[0].status).toBe('UNCERTAIN')
    status = 'ACCEPTED'
    await act(async () => { await jest.advanceTimersByTimeAsync(FISCAL_POLL_MS + 10) })
    expect(result.current.state?.documents[0].status).toBe('ACCEPTED')
    const settled = server.calls.length
    await act(async () => { await jest.advanceTimersByTimeAsync(FISCAL_POLL_MS * 4) })
    expect(server.calls).toHaveLength(settled)
  })
})

describe('useFiscalAttention', () => {
  beforeEach(() => { jest.useFakeTimers() })
  afterEach(() => { jest.useRealTimers() })
  const attention = { blocked: 1, rejected: 0, unsent: 0, unsentSince: null, unsentReason: null, deliveryFailed: 0, alerts: [] }

  it('se repite cada pocos minutos y sin permiso no consulta', async () => {
    const server = setup(() => ({ fiscalAttention: attention }))
    const { result, rerender } = renderHook(({ skip }) => useFiscalAttention({ skip }), { wrapper: server.wrapper, initialProps: { skip: true } })
    await act(async () => { await jest.advanceTimersByTimeAsync(FISCAL_ATTENTION_POLL_MS * 2) })
    expect(server.calls).toHaveLength(0)
    expect(result.current).toBeNull()
    rerender({ skip: false })
    await act(async () => { await jest.advanceTimersByTimeAsync(10) })
    expect(result.current).toEqual(attention)
    await act(async () => { await jest.advanceTimersByTimeAsync(FISCAL_ATTENTION_POLL_MS) })
    expect(server.calls).toHaveLength(2)
  })

  it('con un servidor sin el campo no avisa ni insiste', async () => {
    const rejected = Object.assign(new Error('Response not successful: Received status code 400'), { result: { errors: [{ message: 'Cannot query field "fiscalAttention" on type "Query".' }] } })
    const server = setup(() => rejected)
    const { result } = renderHook(() => useFiscalAttention(), { wrapper: server.wrapper })
    await act(async () => { await jest.advanceTimersByTimeAsync(FISCAL_ATTENTION_POLL_MS * 3) })
    expect(result.current).toBeNull()
    expect(server.calls).toHaveLength(1)
  })
})

describe('useReceivedFiscalDocument', () => {
  it('si se elige otro archivo durante la lectura, gana el último', async () => {
    const pending: Array<(value: Answer) => void> = []
    const server = setup(() => new Promise<Answer>(resolve => { pending.push(resolve) }))
    const { result } = renderHook(() => useReceivedFiscalDocument(), { wrapper: server.wrapper })
    const reads: Array<Promise<unknown>> = []

    await act(async () => { reads.push(result.current.read('<a/>'), result.current.read('<b/>')); await Promise.resolve() })
    await act(async () => {
      pending[1](new GraphQLError('El archivo no es una factura electrónica'))
      pending[0]({ readReceivedFiscalDocument: { number: 'VIEJA' } })
      await Promise.all(reads)
    })
    expect(result.current).toMatchObject({ document: null, error: 'El archivo no es una factura electrónica', loading: false })
  })
})
