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
