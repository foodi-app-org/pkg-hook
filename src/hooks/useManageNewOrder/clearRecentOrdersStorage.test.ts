import { clearRecentOrdersStorage } from './index'

const memoryStorage = (initial: Record<string, string>): Storage => {
  const data = new Map(Object.entries(initial))
  return {
    get length () { return data.size },
    key: (index: number) => [...data.keys()][index] ?? null,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => { data.set(key, value) },
    removeItem: (key: string) => { data.delete(key) },
    clear: () => { data.clear() }
  }
}

describe('clearRecentOrdersStorage', () => {
  const globalWithWindow = globalThis as { window?: { localStorage: Storage } }
  afterEach(() => { delete globalWithWindow.window })

  it('borra los pedidos recientes de todas las tiendas y deja el resto', () => {
    const localStorage = memoryStorage({
      'venty.recentOrders.v1:store-a': '[]',
      'venty.recentOrders.v1:store-b': '[]',
      'other.key': 'keep'
    })
    globalWithWindow.window = { localStorage }

    expect(clearRecentOrdersStorage()).toBe(true)
    expect(localStorage.length).toBe(1)
    expect(localStorage.getItem('other.key')).toBe('keep')
  })

  it('sin window (SSR) no hace nada', () => {
    expect(clearRecentOrdersStorage()).toBe(false)
  })
})
