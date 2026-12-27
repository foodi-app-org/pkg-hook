/** @jest-environment jsdom */
import { ApolloClient, ApolloLink, ApolloProvider, gql, InMemoryCache, Observable } from '@apollo/client'
import { act, renderHook, waitFor } from '@testing-library/react'
import React from 'react'

import { useSupplierImportDraft, useSupplierImportProgress } from '.'

type Handler = (variables: Record<string, unknown>) => unknown
const job = (values: Record<string, unknown> = {}) => ({
  __typename: 'SupplierImportJob', id: 'job-1', status: 'PENDING', fileName: 'a.csv', totalRows: 3, processedRows: 0, failedRows: 0, createdByName: null, createdAt: '2026-12-26T00:00:00Z',
  confirmedAt: null, finishedAt: null, error: null, summary: null, report: null, ...values
})
const payload = (values: Record<string, unknown> = {}) => ({ __typename: 'SupplierImportPayload', success: true, message: null, code: null, job: job(values) })

const setup = (handlers: Record<string, Handler>) => {
  const calls: Array<[string, Record<string, unknown>]> = []
  let emit: (value: unknown) => void = () => undefined
  const link = new ApolloLink(operation => new Observable(observer => {
    const { operationName: name, variables } = operation
    calls.push([name, variables])
    if (name === 'supplierImportProgress') { emit = value => observer.next({ data: { supplierImportProgress: value } }); return }
    Promise.resolve().then(() => handlers[name](variables)).then(value => { observer.next({ data: { [name]: value } }); observer.complete() }, error => observer.error(error))
  }))
  const client = new ApolloClient({ link, cache: new InMemoryCache() })
  const wrapper = ({ children }: { children: React.ReactNode }) => React.createElement(ApolloProvider, { client, children })
  return { calls, client, wrapper, emit: (value: unknown) => emit(value) }
}
const rows = Array.from({ length: 1100 }, (_, index) => ({ rowNumber: index + 2, docNumber: String(index) }))

describe('useSupplierImportDraft', () => {
  it('sube por lotes de 500, repite el lote que se cortó y valida', async () => {
    let cut = false
    const { calls, wrapper } = setup({
      createSupplierImport: () => payload(),
      appendSupplierImportRows: () => { if (calls.length === 3 && !cut) { cut = true; throw new Error('red') } return payload() },
      validateSupplierImport: () => payload({ totalRows: 1100 })
    })
    const { result } = renderHook(() => useSupplierImportDraft(), { wrapper })
    let created: unknown
    await act(async () => { created = await result.current.start({ idempotencyKey: 'simp-key-1', fileName: 'a.csv', rows }) })
    expect(created).toMatchObject({ id: 'job-1', totalRows: 1100 })
    expect(calls.filter(([name]) => name === 'appendSupplierImportRows').map(([, variables]) => (variables.rows as unknown[]).length)).toEqual([500, 500, 500, 100])
    expect(result.current).toMatchObject({ phase: 'idle', progress: { sent: 1100, percent: 100 }, error: null })
  })

  it('reemplazar un borrador lo descarta solo cuando el nuevo quedó listo', async () => {
    const handlers = { createSupplierImport: () => payload({ id: 'job-2' }), appendSupplierImportRows: () => payload({ id: 'job-2' }), validateSupplierImport: () => payload({ id: 'job-2' }), discardSupplierImport: () => payload({ status: 'CANCELLED' }) }
    const { calls, wrapper } = setup(handlers)
    const { result } = renderHook(() => useSupplierImportDraft(), { wrapper })
    await act(async () => { await result.current.start({ idempotencyKey: 'simp-key-2', fileName: 'b.csv', rows: rows.slice(0, 1), replaceJobId: 'job-1' }) })
    expect(calls.map(([name]) => name)).toEqual(['createSupplierImport', 'appendSupplierImportRows', 'validateSupplierImport', 'discardSupplierImport'])
    expect(calls.at(-1)?.[1]).toEqual({ jobId: 'job-1' })
  })

  it('un archivo ya confirmado empieza otro borrador; un rechazo del servidor se muestra', async () => {
    const { calls, wrapper } = setup({
      createSupplierImport: ({ idempotencyKey }) => idempotencyKey === 'simp-key-1' ? payload({ status: 'COMPLETED' }) : payload({ id: 'job-2' }),
      appendSupplierImportRows: () => ({ ...payload(), success: false, message: 'Demasiadas filas' })
    })
    const { result } = renderHook(() => useSupplierImportDraft(), { wrapper })
    await act(async () => { await result.current.start({ idempotencyKey: 'simp-key-1', fileName: 'a.csv', rows: rows.slice(0, 1) }) })
    expect(calls.at(-1)).toEqual(['appendSupplierImportRows', { jobId: 'job-2', rows: rows.slice(0, 1) }])
    expect(result.current).toMatchObject({ phase: 'error', error: 'Demasiadas filas' })
  })
})

describe('useSupplierImportProgress', () => {
  const DIRECTORY = gql`query thirdParties { thirdParties { total } }`
  const event = (values: Record<string, unknown>) => ({ __typename: 'SupplierImportProgress', jobId: 'job-1', status: 'PROCESSING', totalRows: 3, processedRows: 1, failedRows: 0, ...values })

  it('sigue los eventos en vivo y al terminar trae el reporte y renueva el directorio abierto', async () => {
    let current: Record<string, unknown> = { status: 'QUEUED' }
    let suppliers = 1
    const { wrapper, client, emit } = setup({ supplierImport: () => payload(current), thirdParties: () => ({ __typename: 'ThirdPartyPage', total: suppliers }) })
    const totals: number[] = []
    const directory = client.watchQuery({ query: DIRECTORY, fetchPolicy: 'cache-and-network' }).subscribe(({ data }) => { if (data?.thirdParties) {totals.push(data.thirdParties.total)} })
    const { result } = renderHook(() => useSupplierImportProgress('job-1'), { wrapper })
    await waitFor(() => { expect(result.current.progress?.status).toBe('QUEUED') })
    act(() => { emit(event({})) })
    await waitFor(() => { expect(result.current.percent).toBe(33) })
    current = { status: 'COMPLETED', processedRows: 3, report: { __typename: 'SupplierImportReport', created: 3, updated: 0, restored: 0, skipped: 0, failed: 0, durationMs: 5 } }
    suppliers = 4
    act(() => { emit(event({ status: 'COMPLETED', processedRows: 3 })) })
    await waitFor(() => { expect(result.current).toMatchObject({ finished: true, percent: 100, job: { report: { created: 3 } } }) })
    await waitFor(() => { expect(totals.at(-1)).toBe(4) })
    directory.unsubscribe()
  })

  it('tras reintentar, el evento final del intento anterior no lo da por terminado', async () => {
    let current: Record<string, unknown> = { status: 'PROCESSING' }
    const { wrapper, client, emit } = setup({ supplierImport: () => payload(current) })
    const { result } = renderHook(() => useSupplierImportProgress('job-1'), { wrapper })
    await waitFor(() => { expect(result.current.progress?.status).toBe('PROCESSING') })
    current = { status: 'COMPLETED_WITH_ERRORS', processedRows: 3, failedRows: 1 }
    act(() => { emit(event({ status: 'COMPLETED_WITH_ERRORS', processedRows: 3, failedRows: 1 })) })
    await waitFor(() => { expect(result.current.job?.status).toBe('COMPLETED_WITH_ERRORS') })
    act(() => { client.cache.modify({ id: 'SupplierImportJob:job-1', fields: { status: () => 'QUEUED', processedRows: () => 2, failedRows: () => 0 } }) })
    await waitFor(() => { expect(result.current).toMatchObject({ finished: false, progress: { status: 'QUEUED', processedRows: 2 } }) })
    act(() => { emit(event({ status: 'COMPLETED', processedRows: 3 })) })
    await waitFor(() => { expect(result.current.finished).toBe(true) })
  })

  it('sin eventos consulta cada 3 s hasta que termina', async () => {
    jest.useFakeTimers()
    try {
      let current: Record<string, unknown> = { status: 'PROCESSING', processedRows: 1 }
      const { wrapper } = setup({ supplierImport: () => payload(current) })
      const { result } = renderHook(() => useSupplierImportProgress('job-1'), { wrapper })
      await act(async () => { await jest.advanceTimersByTimeAsync(10) })
      expect(result.current.finished).toBe(false)
      current = { status: 'COMPLETED', processedRows: 3 }
      await act(async () => { await jest.advanceTimersByTimeAsync(3100) })
      expect(result.current).toMatchObject({ finished: true, disconnected: false })
    } finally { jest.useRealTimers() }
  })
})
