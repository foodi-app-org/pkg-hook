import { ApolloClient, ApolloLink, ApolloProvider, InMemoryCache, Observable } from '@apollo/client'
import { act, renderHook } from '@testing-library/react'
import React from 'react'

import { useRegisterInventoryEntry } from './useInventoryEntry'

type Reply = Record<string, unknown> | Error

const setup = (replies: Reply[]) => {
  const keys: string[] = []
  const link = new ApolloLink(operation => new Observable(observer => {
    keys.push((operation.variables.input as { idempotencyKey: string }).idempotencyKey)
    const reply = replies.shift() as Reply
    if (reply instanceof Error) observer.error(reply)
    else {
      observer.next({ data: { registerInventoryEntry: { __typename: 'R', success: true, message: 'ok', code: null, units: 1, stock: 5, unitCost: null, value: null, replayed: false, ...reply } } })
      observer.complete()
    }
  }))
  const client = new ApolloClient({ link, cache: new InMemoryCache() })
  const wrapper = ({ children }: { children: React.ReactNode }) => <ApolloProvider client={client}>{children}</ApolloProvider>
  const { result } = renderHook(() => useRegisterInventoryEntry(), { wrapper })
  const send = async (units: number) => {
    let response: Awaited<ReturnType<typeof result.current[0]>> | undefined
    await act(async () => { response = await result.current[0]({ unitType: 'PRODUCT', unitId: 'p-1', origin: 'COUNT', units, note: 'Conteo' }) })
    return response
  }
  return { keys, send }
}

describe('useRegisterInventoryEntry', () => {
  it('reintentar los mismos datos tras un corte usa la misma clave; al aplicarse se renueva', async () => {
    const { keys, send } = setup([new Error('sin red'), {}, {}])
    expect(await send(3)).toMatchObject({ success: false })
    expect(await send(3)).toMatchObject({ success: true, stock: 5 })
    await send(3)
    expect(keys[1]).toBe(keys[0])
    expect(keys[2]).not.toBe(keys[1])
  })

  it('cambiar la cantidad es otra entrada: clave nueva', async () => {
    const { keys, send } = setup([{ success: false, code: 'X' }, {}])
    await send(3)
    await send(4)
    expect(keys[1]).not.toBe(keys[0])
  })
})
