import { ApolloClient, ApolloLink, ApolloProvider, InMemoryCache, Observable } from '@apollo/client'
import { act, renderHook } from '@testing-library/react'
import React from 'react'

import { useDeleteProductsFood } from './index'

it.each([[1, 0], [0, 1]])('un producto con estado %i pide que quede en %i, no el que ya tiene', async (current, wanted) => {
  const sent: unknown[] = []
  const link = new ApolloLink(operation => new Observable(observer => {
    sent.push(operation.variables.input)
    observer.next({ data: { updateProductFoods: { __typename: 'R', success: true, message: 'ok', errors: null, data: null } } })
    observer.complete()
  }))
  const client = new ApolloClient({ link, cache: new InMemoryCache() })
  const { result } = renderHook(() => useDeleteProductsFood(), { wrapper: ({ children }) => <ApolloProvider client={client}>{children}</ApolloProvider> })
  await act(async () => { await result.current.handleDelete({ pId: 'pizza', pState: current } as never) })
  expect(sent).toEqual([{ pId: 'pizza', pState: wanted }])
})
