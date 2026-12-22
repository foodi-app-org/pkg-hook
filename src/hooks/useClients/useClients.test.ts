import { ApolloClient, ApolloLink, ApolloProvider, InMemoryCache, Observable } from '@apollo/client'
import { createElement } from 'react'
import { renderToString } from 'react-dom/server'

import { GET_ALL_CLIENTS } from './queries'

import { buildGetAllClientsVariables, useEditClient } from './index'

describe('buildGetAllClientsVariables', () => {
  it('usa clientes activos, orden más recientes y sin fechas por defecto', () => {
    expect(buildGetAllClientsVariables({})).toEqual({
      status: 'active',
      sort: 'newest',
      max: 100,
      page: 1,
      withCounts: false
    })
  })

  it('normaliza la búsqueda: recorta y colapsa espacios; vacía se omite', () => {
    expect(buildGetAllClientsVariables({ search: '   Ana    Gómez ' }).search).toBe('Ana Gómez')
    expect(buildGetAllClientsVariables({ search: '   ' })).not.toHaveProperty('search')
  })

  it('incluye el rango de fechas solo cuando se indica', () => {
    const from = '2026-01-01T00:00:00.000Z'
    const to = '2026-01-31T23:59:59.999Z'
    expect(buildGetAllClientsVariables({ fromDate: from, toDate: to })).toMatchObject({ fromDate: from, toDate: to })
    expect(buildGetAllClientsVariables({ fromDate: from })).not.toHaveProperty('toDate')
  })

  it('permite listar inactivos y solicitar contadores', () => {
    expect(buildGetAllClientsVariables({ status: 'inactive', withCounts: true, sort: 'name' })).toMatchObject({
      status: 'inactive',
      sort: 'name',
      withCounts: true
    })
  })
})

describe('useEditClient', () => {
  it('tras editar, el listado abierto trae la fila y el updateAt nuevos', async () => {
    const row = {
      __typename: 'Clients', cliId: 'c1', idStore: 's1', idUser: null, clState: 1, clientNumber: null, ClientAddress: null,
      ccClient: null, gender: 0, clientLastName: null, clientName: 'Ana', default: false, createAt: 'v0', updateAt: 'v1'
    }
    let saved = row
    const link = new ApolloLink(({ operationName }) => {
      if (operationName === 'editOneClient') { saved = { ...row, clientName: 'Ana B', updateAt: 'v2' } }
      const data = operationName === 'editOneClient'
        ? { editOneClient: { __typename: 'ResponseClient', success: true, message: 'ok', code: null, data: saved } }
        : { getAllClients: { __typename: 'ResponseClients', success: true, message: 'ok', data: [saved], pagination: null, counts: null, errors: null } }
      return Observable.of({ data })
    })
    const client = new ApolloClient({ link, cache: new InMemoryCache() })
    const seen: Array<string | undefined> = []
    const list = client.watchQuery({ query: GET_ALL_CLIENTS, variables: buildGetAllClientsVariables({}) })
      .subscribe(({ data }) => { seen.push(data?.getAllClients?.data?.[0]?.updateAt) })
    await new Promise(resolve => { setTimeout(resolve, 10) })
    expect(seen).toEqual(['v1'])

    let edit: ReturnType<typeof useEditClient>[0] | undefined
    const Probe = () => { [edit] = useEditClient(); return null }
    renderToString(createElement(ApolloProvider, { client, children: createElement(Probe) }))
    await edit?.({ variables: { input: { cliId: 'c1', clientName: 'Ana B', updateAt: 'v1' } } })
    await new Promise(resolve => { setTimeout(resolve, 10) })
    list.unsubscribe()
    expect(seen).toEqual(['v1', 'v2'])
  })
})
