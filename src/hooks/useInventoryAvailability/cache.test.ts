import { gql, InMemoryCache } from '@apollo/client'

import { applyAvailability } from './cache'

const QUERY = gql`query { products { pId stock reservedStock availableStock shortageStock } }`

const setup = () => {
  const cache = new InMemoryCache({
    typePolicies: { ProductFood: { keyFields: product => `ProductFood:${(product as { pId: string }).pId}` } }
  })
  cache.writeQuery({ query: QUERY, data: { products: [{ __typename: 'ProductFood', pId: 'combo', stock: 12, reservedStock: 0, availableStock: 12, shortageStock: 0 }] } })

  return { cache, read: () => cache.readQuery<{ products: Array<Record<string, number>> }>({ query: QUERY })!.products[0] }
}
const unit = (available: number, reserved: number) => ({ unitType: 'PRODUCT', unitId: 'combo', onHand: 12, reserved, available, shortage: 0, managed: true })

describe('applyAvailability', () => {
  it('actualiza solo la tarjeta afectada', () => {
    const { cache, read } = setup()
    expect(applyAvailability(cache, [unit(5, 7)], 2, new Map())).toBe(1)
    expect(read()).toMatchObject({ availableStock: 5, reservedStock: 7, stock: 12 })
  })

  it('aplica el cambio de modo de inventario hecho en otro equipo', () => {
    const query = gql`query { products { pId stock manageStock } }`
    const cache = new InMemoryCache({ typePolicies: { ProductFood: { keyFields: product => `ProductFood:${(product as { pId: string }).pId}` } } })
    cache.writeQuery({ query, data: { products: [{ __typename: 'ProductFood', pId: 'combo', stock: 12, manageStock: true }] } })
    applyAvailability(cache, [{ ...unit(0, 0), onHand: 0, managed: false }], 3, new Map())
    expect(cache.readQuery<any>({ query })!.products[0]).toMatchObject({ manageStock: false, stock: 0 })
  })

  it('ignora eventos duplicados o más viejos', () => {
    const { cache, read } = setup()
    const versions = new Map<string, number>()
    applyAvailability(cache, [unit(5, 7)], 10, versions)
    expect(applyAvailability(cache, [unit(12, 0)], 9, versions)).toBe(0)
    expect(applyAvailability(cache, [unit(12, 0)], 10, versions)).toBe(0)
    expect(read()).toMatchObject({ availableStock: 5, reservedStock: 7 })
  })

  it('unidades que no están en caché no fallan', () => {
    const { cache } = setup()
    expect(applyAvailability(cache, [{ ...unit(1, 1), unitId: 'ghost' }], 3, new Map())).toBe(0)
  })
})

describe('unidades eliminadas del catálogo', () => {
  const { InMemoryCache, gql } = jest.requireActual('@apollo/client') as typeof import('@apollo/client')
  const { notifyCatalogUnitsRemoved, onCatalogUnitsRemoved, removeUnits } = jest.requireActual('./cache') as typeof import('./cache')
  const EXTRAS = gql`query Extras($pId: ID) { ExtProductFoodsAll(pId: $pId) { exPid extraName } }`

  const buildCache = () => {
    const cache = new InMemoryCache({ typePolicies: { ExtProductFood: { keyFields: ['exPid'] } } })
    cache.writeQuery({
      query: EXTRAS,
      variables: { pId: 'p1' },
      data: { ExtProductFoodsAll: [
        { __typename: 'ExtProductFood', exPid: 'ex-1', extraName: 'mermelada' },
        { __typename: 'ExtProductFood', exPid: 'ex-2', extraName: 'queso' }
      ] }
    })
    return cache
  }
  const names = (cache: InstanceType<typeof InMemoryCache>): string[] =>
    ((cache.readQuery({ query: EXTRAS, variables: { pId: 'p1' } }) as { ExtProductFoodsAll: Array<{ extraName: string }> } | null)?.ExtProductFoodsAll ?? []).map(extra => extra.extraName)

  it('toda lista que referenciaba la unidad deja de mostrarla', () => {
    const cache = buildCache()
    expect(removeUnits(cache, [{ unitType: 'EXTRA', unitId: 'ex-1' }])).toBe(1)
    expect(names(cache)).toEqual(['queso'])
  })

  it('una unidad que no está en caché no rompe ni cuenta', () => {
    const cache = buildCache()
    expect(removeUnits(cache, [{ unitType: 'EXTRA', unitId: 'no-existe' }])).toBe(0)
    expect(names(cache)).toEqual(['mermelada', 'queso'])
  })

  it('avisa a los oyentes (venta abierta) y deja de avisar al desuscribir', () => {
    const cache = buildCache()
    const listener = jest.fn()
    const unsubscribe = onCatalogUnitsRemoved(listener)
    notifyCatalogUnitsRemoved(cache, [{ unitType: 'EXTRA', unitId: 'ex-2' }])
    expect(listener).toHaveBeenCalledWith([{ unitType: 'EXTRA', unitId: 'ex-2' }])
    expect(names(cache)).toEqual(['mermelada'])
    unsubscribe()
    notifyCatalogUnitsRemoved(cache, [{ unitType: 'EXTRA', unitId: 'ex-1' }])
    expect(listener).toHaveBeenCalledTimes(1)
  })

  describe('productos', () => {
    const CATALOG = gql`query Catalog($page: Int) { productFoodsAll(page: $page) { success data { pId pName } } }`
    const CATEGORIES = gql`query Categories { getCatProductsWithProduct { totalCount catProductsWithProduct { carProId productFoodsAll { pId pName } } } }`
    const ORDER = gql`query Order { getOneSalesStore { pCodeRef productFood { pId pName } } }`
    const product = (pId: string, pName: string) => ({ __typename: 'ProductFood', pId, pName })

    const buildProducts = () => {
      const cache = new InMemoryCache({ typePolicies: {
        ProductFood: { keyFields: ['pId'] },
        ExtProductFood: { keyFields: ['exPid'] },
        CatProductWithProduct: { keyFields: ['carProId'] }
      } })
      for (const page of [1, 2]) {
        cache.writeQuery({
          query: CATALOG,
          variables: { page },
          data: { productFoodsAll: { __typename: 'ProductFoodsResponse', success: true, data: [product('p1', 'arepa'), product(`p${page + 1}`, `otro ${page}`)] } }
        })
      }
      cache.writeQuery({
        query: CATEGORIES,
        data: { getCatProductsWithProduct: { __typename: 'CatProductsResponse', totalCount: 2, catProductsWithProduct: [
          { __typename: 'CatProductWithProduct', carProId: 'c1', productFoodsAll: [product('p1', 'arepa'), product('p2', 'otro 1')] },
          { __typename: 'CatProductWithProduct', carProId: 'c2', productFoodsAll: [product('p3', 'otro 2')] }
        ] } }
      })
      cache.writeQuery({ query: ORDER, data: { getOneSalesStore: { __typename: 'StoreOrder', pCodeRef: 'REF-1', productFood: product('p1', 'arepa') } } })
      return cache
    }
    const catalog = (cache: InstanceType<typeof InMemoryCache>, page: number): string[] =>
      (cache.readQuery({ query: CATALOG, variables: { page } }) as { productFoodsAll: { data: Array<{ pName: string }> } }).productFoodsAll.data.map(item => item.pName)
    const categories = (cache: InstanceType<typeof InMemoryCache>): string[][] =>
      (cache.readQuery({ query: CATEGORIES }) as { getCatProductsWithProduct: { catProductsWithProduct: Array<{ productFoodsAll: Array<{ pName: string }> }> } })
        .getCatProductsWithProduct.catProductsWithProduct.map(category => category.productFoodsAll.map(item => item.pName))

    it('el producto sale de todas las listas del catálogo (cada página y cada categoría)', () => {
      const cache = buildProducts()
      expect(removeUnits(cache, [{ unitType: 'PRODUCT', unitId: 'p1' }])).toBe(1)
      expect(catalog(cache, 1)).toEqual(['otro 1'])
      expect(catalog(cache, 2)).toEqual(['otro 2'])
      expect(categories(cache)).toEqual([['otro 1'], ['otro 2']])
    })

    it('una consulta con el producto en un campo objeto sigue leyendo completa (no se pide de nuevo)', () => {
      const cache = buildProducts()
      removeUnits(cache, [{ unitType: 'PRODUCT', unitId: 'p1' }])
      const result = cache.diff({ query: ORDER, optimistic: true, returnPartialData: true })
      expect(result.complete).toBe(true)
      expect(result.result).toEqual({ getOneSalesStore: { __typename: 'StoreOrder', pCodeRef: 'REF-1', productFood: { __typename: 'ProductFood', pId: 'p1', pName: 'arepa' } } })
    })

    it('un complemento con el mismo id que un producto no lo quita del catálogo', () => {
      const cache = buildProducts()
      expect(removeUnits(cache, [{ unitType: 'EXTRA', unitId: 'p1' }])).toBe(0)
      expect(catalog(cache, 1)).toEqual(['arepa', 'otro 1'])
    })

    it('otro tipo con el mismo pId dentro de una lista del catálogo no se quita', () => {
      const TAGGED = gql`query Tagged { getCatProductsWithProduct { carProId tags { pId nameTag } productFoodsAll { pId pName } } }`
      const cache = new InMemoryCache({ typePolicies: { ProductFood: { keyFields: ['pId'] } } })
      cache.writeQuery({ query: TAGGED, data: { getCatProductsWithProduct: [{
        __typename: 'CatProductWithProduct',
        carProId: 'c1',
        tags: [{ __typename: 'ProductTag', pId: 'p1', nameTag: 'nuevo' }],
        productFoodsAll: [product('p1', 'arepa'), product('p2', 'otro 1')]
      }] } })
      expect(removeUnits(cache, [{ unitType: 'PRODUCT', unitId: 'p1' }])).toBe(1)
      expect(cache.readQuery({ query: TAGGED })).toEqual({ getCatProductsWithProduct: [{
        __typename: 'CatProductWithProduct',
        carProId: 'c1',
        tags: [{ __typename: 'ProductTag', pId: 'p1', nameTag: 'nuevo' }],
        productFoodsAll: [{ __typename: 'ProductFood', pId: 'p2', pName: 'otro 1' }]
      }] })
    })

    it('un producto que no está en ninguna lista no cuenta', () => {
      const cache = buildProducts()
      expect(removeUnits(cache, [{ unitType: 'PRODUCT', unitId: 'no-existe' }])).toBe(0)
      expect(categories(cache)).toEqual([['arepa', 'otro 1'], ['otro 2']])
    })
  })

  it('un oyente que falla no impide avisar a los demás', () => {
    const cache = buildCache()
    const ok = jest.fn()
    const offBad = onCatalogUnitsRemoved(() => { throw new Error('falló') })
    const offOk = onCatalogUnitsRemoved(ok)
    expect(() => notifyCatalogUnitsRemoved(cache, [{ unitType: 'EXTRA', unitId: 'ex-1' }])).not.toThrow()
    expect(ok).toHaveBeenCalledTimes(1)
    offBad(); offOk()
  })
})

describe('aviso de disponibilidad a la venta abierta', () => {
  const { onUnitsAvailability } = jest.requireActual('./cache') as typeof import('./cache')

  it('entrega también lo que no está en caché y descarta versiones viejas', () => {
    const { cache } = setup()
    const versions = new Map<string, number>()
    const listener = jest.fn()
    const stop = onUnitsAvailability(listener)
    const ghost = { ...unit(1, 1), unitId: 'ghost' }
    applyAvailability(cache, [ghost], 5, versions)
    applyAvailability(cache, [ghost], 4, versions)
    expect(listener.mock.calls).toEqual([[[ghost]]])
    stop()
    applyAvailability(cache, [ghost], 6, versions)
    expect(listener).toHaveBeenCalledTimes(1)
  })
})

describe('unidades apartadas en el evento en vivo', () => {
  const HELD = gql`query Held { productFoodsOne { pId reservedStock blockedStock } }`
  const read = (events: Array<{ version: number, reserved: number, blocked?: number | null }>) => {
    const cache = new InMemoryCache({ typePolicies: { ProductFood: { keyFields: ['pId'] } } })
    cache.writeQuery({ query: HELD, data: { productFoodsOne: { __typename: 'ProductFood', pId: 'p1', reservedStock: 0, blockedStock: 1 } } })
    const versions = new Map<string, number>()
    for (const { version, ...values } of events) {
      applyAvailability(cache, [{ unitType: 'PRODUCT', unitId: 'p1', onHand: 10, available: 5, shortage: 0, managed: true, ...values }], version, versions)
    }
    return (cache.readQuery({ query: HELD }) as { productFoodsOne: unknown }).productFoodsOne
  }

  it('escribe lo apartado, también cuando vuelve a cero', () => {
    expect(read([{ version: 1, reserved: 5, blocked: 4 }])).toMatchObject({ reservedStock: 5, blockedStock: 4 })
    expect(read([{ version: 1, reserved: 5, blocked: 4 }, { version: 2, reserved: 1, blocked: 0 }])).toMatchObject({ reservedStock: 1, blockedStock: 0 })
  })

  it('un servidor anterior no lo envía: conserva el valor leído', () => {
    expect(read([{ version: 1, reserved: 5 }])).toMatchObject({ reservedStock: 5, blockedStock: 1 })
    expect(read([{ version: 1, reserved: 5, blocked: null }])).toMatchObject({ blockedStock: 1 })
  })
})

describe('unidades en pedidos de un producto sin control de inventario', () => {
  const OPEN = gql`query Open { productFoodsOne { pId manageStock reservedStock openOrderUnits } }`
  const read = (events: Array<{ version: number, openOrders?: number | null }>) => {
    const cache = new InMemoryCache({ typePolicies: { ProductFood: { keyFields: ['pId'] } } })
    cache.writeQuery({ query: OPEN, data: { productFoodsOne: { __typename: 'ProductFood', pId: 'p1', manageStock: false, reservedStock: 0, openOrderUnits: 2 } } })
    const versions = new Map<string, number>()
    for (const { version, ...values } of events) {
      applyAvailability(cache, [{ unitType: 'PRODUCT', unitId: 'p1', onHand: 0, reserved: 0, available: 0, shortage: 0, managed: false, ...values }], version, versions)
    }
    return (cache.readQuery({ query: OPEN }) as { productFoodsOne: unknown }).productFoodsOne
  }

  it('sigue el evento aunque no haya reserva, también cuando vuelve a cero', () => {
    expect(read([{ version: 1, openOrders: 3 }])).toMatchObject({ reservedStock: 0, openOrderUnits: 3 })
    expect(read([{ version: 1, openOrders: 3 }, { version: 2, openOrders: 0 }])).toMatchObject({ openOrderUnits: 0 })
  })

  it('un servidor anterior no lo envía: conserva el valor leído', () => {
    expect(read([{ version: 1 }])).toMatchObject({ openOrderUnits: 2 })
    expect(read([{ version: 1, openOrders: null }])).toMatchObject({ openOrderUnits: 2 })
  })
})
