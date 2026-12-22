import { ApolloClient, ApolloLink, ApolloProvider, InMemoryCache, Observable } from '@apollo/client'
import { act, renderHook } from '@testing-library/react'
import React from 'react'

import { useDessertWithPrice } from './index'

type Row = { createKey: string, extraName: string }

const setup = (replies: Array<Record<string, unknown> | Error>, asksOpenAccounts = false) => {
  const sent: Array<Record<string, unknown>> = []
  const notices: string[] = []
  const link = new ApolloLink(operation => new Observable(observer => {
    sent.push(operation.variables)
    const reply = replies.shift() as Record<string, unknown> | Error
    if (reply instanceof Error) { observer.error(reply); return }
    const field = operation.operationName === 'deleteExtraProduct' ? 'deleteExtraProduct' : 'updateMultipleExtProduct'
    observer.next({ data: { [field]: { __typename: 'R', success: true, message: 'ok', data: null, errors: null, ...reply } } })
    observer.complete()
  }))
  const client = new ApolloClient({ link, cache: new InMemoryCache() })
  const wrapper = ({ children }: { children: React.ReactNode }) => <ApolloProvider client={client}>{children}</ApolloProvider>
  const dataExtra: unknown[] = []
  const sendNotification = ((notice: { description: string }) => { notices.push(notice.description); return notice }) as never
  const { result } = renderHook(() => useDessertWithPrice({ dataExtra, sendNotification, asksOpenAccounts }), { wrapper })
  const rows = (index: number) => (sent[index].inputLineItems as { setData: Row[] }).setData
  return { result, sent, rows, notices }
}
const lines = (...names: string[]) => ({ Lines: names.map(extraName => ({ extraName, extraPrice: '3000', exState: true, manageStock: true, stock: 5 })) })

describe('Alta de complementos: reintentos', () => {
  const save = async (view: ReturnType<typeof setup>, ...names: string[]) => {
    if (names.length > 0) await act(async () => { view.result.current.setLine(lines(...names) as never) })
    await act(async () => { await Promise.resolve(view.result.current.handleSubmit({ pId: 'pizza' })).catch(() => undefined) })
  }

  it('tras un corte, repetir envía las mismas claves; después de guardar, otra alta igual lleva claves nuevas', async () => {
    const view = setup([new Error('sin red'), {}, {}])
    await save(view, 'Queso', 'Tocineta')
    await save(view)
    await save(view, 'Queso', 'Tocineta')
    const keys = [0, 1, 2].map(index => view.rows(index).map(row => row.createKey))
    expect(new Set(keys[0]).size).toBe(2)
    expect(keys[1]).toEqual(keys[0])
    expect(keys[2].some(key => keys[1].includes(key))).toBe(false)
  })

  it('dos complementos iguales en el mismo envío no comparten clave', async () => {
    const view = setup([{}])
    await save(view, 'Queso', 'Queso')
    expect(new Set(view.rows(0).map(row => row.createKey)).size).toBe(2)
  })
})

describe('Eliminar un complemento que está en cuentas abiertas', () => {
  const asked = { success: false, message: 'Está en 1 cuenta abierta.', errors: [{ __typename: 'E', type: 'EXTRA_CONFIRM_OPEN_ACCOUNTS', message: 'Está en 1 cuenta abierta.' }] }
  const load = async (view: ReturnType<typeof setup>) => { await act(async () => { view.result.current.setLine({ Lines: [{ exPid: 'queso', extraName: 'Queso', extraPrice: 1 }] } as never) }) }
  const names = (view: ReturnType<typeof setup>) => view.result.current.LineItems.Lines.map(line => line.extraName)

  it('la pantalla que sabe preguntar: conserva la fila, espera y solo al confirmar lo envía', async () => {
    const view = setup([asked, asked, {}], true)
    await load(view)
    await act(async () => { await view.result.current.handleRemove(0, 'queso') })
    expect(view.result.current.pendingRemoval).toEqual({ index: 0, exPid: 'queso', message: 'Está en 1 cuenta abierta.' })
    expect(names(view)).toEqual(['Queso'])
    act(() => { view.result.current.cancelRemoval() })
    expect(view.result.current.pendingRemoval).toBeNull()
    expect(view.sent).toHaveLength(1)

    await act(async () => { await view.result.current.handleRemove(0, 'queso') })
    await act(async () => { await view.result.current.confirmRemoval() })
    expect(view.sent.map(variables => variables.confirmOpenAccounts)).toEqual([undefined, undefined, true])
    expect(names(view)).toEqual([])
  })

  it('una pantalla que no pregunta lo avisa y no lo elimina', async () => {
    const view = setup([asked])
    await load(view)
    await act(async () => { await view.result.current.handleRemove(0, 'queso') })
    expect(view.notices).toContain('Está en 1 cuenta abierta.')
    expect(view.result.current.pendingRemoval).toBeNull()
    expect(names(view)).toEqual(['Queso'])
  })
})

describe('La clave de alta viaja con la línea', () => {
  const submit = async (view: ReturnType<typeof setup>) => {
    await act(async () => { await Promise.resolve(view.result.current.handleSubmit({ pId: 'pizza' })).catch(() => undefined) })
  }
  const keyOf = (view: ReturnType<typeof setup>, attempt: number, name: string) => view.rows(attempt).find(row => row.extraName === name)?.createKey

  it('tras un corte, quitar la primera línea, añadir otra y corregir un precio no cambian las claves de las que ya se enviaron', async () => {
    const view = setup([new Error('sin red'), {}])
    await act(async () => { view.result.current.setLine(lines('Queso', 'Tocineta', 'Huevo') as never) })
    await submit(view)
    act(() => { view.result.current.setLine(current => ({ ...current, Lines: [...lines('Pepino').Lines, ...current.Lines.slice(1)] })) })
    act(() => { view.result.current.handleLineChange(2, 'extraPrice', '4500') })
    await submit(view)
    expect(view.rows(1).map(row => row.extraName)).toEqual(['Pepino', 'Tocineta', 'Huevo'])
    expect(keyOf(view, 1, 'Tocineta')).toBe(keyOf(view, 0, 'Tocineta'))
    expect(keyOf(view, 1, 'Huevo')).toBe(keyOf(view, 0, 'Huevo'))
    expect(view.rows(0).map(row => row.createKey)).not.toContain(keyOf(view, 1, 'Pepino'))
  })

  it('guardar dos veces las mismas líneas con respuesta es otra alta: claves nuevas y distintas', async () => {
    const view = setup([{}, {}])
    await act(async () => { view.result.current.setLine(lines('Queso', 'Tocineta') as never) })
    await submit(view)
    await submit(view)
    expect(new Set([...view.rows(0), ...view.rows(1)].map(row => row.createKey)).size).toBe(4)
  })
})
