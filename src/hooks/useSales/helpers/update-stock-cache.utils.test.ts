import { gql, InMemoryCache } from '@apollo/client'

import { updateStockCacheAfterSale } from './update-stock-cache.utils'

const QUERY = gql`query { productFoodsAll { data { pId stock manageStock reservedStock availableStock } } }`

const setup = () => {
  const cache = new InMemoryCache({
    typePolicies: { ProductFood: { keyFields: product => `ProductFood:${(product as { pId: string }).pId}` } }
  })
  cache.writeQuery({
    query: QUERY,
    data: { productFoodsAll: { __typename: 'ProductFoodsAllResponse', data: [{ __typename: 'ProductFood', pId: 'combo', stock: 12, manageStock: true, reservedStock: 7, availableStock: 5 }] } }
  })

  return { cache, read: () => cache.readQuery<{ productFoodsAll: { data: Array<Record<string, unknown>> } }>({ query: QUERY })!.productFoodsAll.data[0] }
}
const sold = (quantity: number) => [{ pId: 'combo', ProQuantity: quantity, dataExtra: [] }] as never

describe('updateStockCacheAfterSale con catálogo normalizado', () => {
  it('venta directa: baja existencias y disponible', () => {
    const { cache, read } = setup()
    updateStockCacheAfterSale(cache, sold(2))
    expect(read()).toMatchObject({ stock: 10, availableStock: 3, reservedStock: 7 })
  })

  it('cobro de una cuenta: baja existencias y comprometido; el disponible no cambia', () => {
    const { cache, read } = setup()
    updateStockCacheAfterSale(cache, sold(7), { fromTableSession: true })
    expect(read()).toMatchObject({ stock: 5, availableStock: 5, reservedStock: 0 })
  })
})
