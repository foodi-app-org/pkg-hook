import { catalogChanged } from './catalog-sync'

import type { DeliveryMethod } from './types'

const method = (over: Partial<DeliveryMethod> = {}) => ({ id: 'm1', code: 'EXT', name: 'Externo', mode: 'THIRD_PARTY_DIRECT', active: true, revision: 1, ...over }) as unknown as DeliveryMethod

describe('catalogChanged', () => {
  it('catálogo idéntico: no cambia', () => {
    expect(catalogChanged([method()], [method()])).toBe(false)
  })
  it('un método desactivado sale del catálogo activo', () => {
    expect(catalogChanged([method(), method({ id: 'm2' })], [method()])).toBe(true)
  })
  it('un método activado aparece', () => {
    expect(catalogChanged([method()], [method(), method({ id: 'm2' })])).toBe(true)
  })
  it('cambio de revisión o tarifa: cambia', () => {
    expect(catalogChanged([method()], [method({ revision: 2 })])).toBe(true)
  })
})
