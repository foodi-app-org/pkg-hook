import { autoRefreshGate } from '../../utils/refreshGate'

import { publishDeliveryCatalogChange, subscribeDeliveryCatalog } from './catalog-events'

describe('subscribeDeliveryCatalog', () => {
  const g = globalThis as { window?: unknown }
  beforeEach(() => { g.window = new EventTarget(); autoRefreshGate.reset() })
  afterEach(() => { delete g.window })

  it('el foco relee una sola vez por intervalo entre todos los suscriptores', () => {
    const a = jest.fn(); const b = jest.fn()
    const offA = subscribeDeliveryCatalog('s1', a)
    const offB = subscribeDeliveryCatalog('s1', b)
    const win = g.window as EventTarget
    win.dispatchEvent(new Event('focus'))
    win.dispatchEvent(new Event('focus'))
    expect(a.mock.calls.length + b.mock.calls.length).toBe(1)
    offA(); offB()
  })

  it('un cambio publicado relee siempre, sin limitador', () => {
    const refresh = jest.fn()
    const off = subscribeDeliveryCatalog('s1', refresh)
    publishDeliveryCatalogChange('s1')
    publishDeliveryCatalogChange('s1')
    publishDeliveryCatalogChange('otra')
    expect(refresh).toHaveBeenCalledTimes(2)
    off()
  })
})
