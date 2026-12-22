import { subscribeConnectionStatus } from './index'

describe('subscribeConnectionStatus', () => {
  it('reports the current status on online and offline events', () => {
    const target = new EventTarget()
    let online = false
    const seen: boolean[] = []
    subscribeConnectionStatus(target, () => online, value => { seen.push(value) })

    target.dispatchEvent(new Event('offline'))
    online = true
    target.dispatchEvent(new Event('online'))

    expect(seen).toEqual([false, true])
  })

  it('removes both listeners on unsubscribe', () => {
    const target = new EventTarget()
    const seen: boolean[] = []
    const unsubscribe = subscribeConnectionStatus(target, () => true, value => { seen.push(value) })

    unsubscribe()
    target.dispatchEvent(new Event('online'))
    target.dispatchEvent(new Event('offline'))

    expect(seen).toEqual([])
  })

  it('adds and removes the same handler for each event', () => {
    const added: Array<[string, unknown]> = []
    const removed: Array<[string, unknown]> = []
    const target = {
      addEventListener: (type: string, handler: unknown) => { added.push([type, handler]) },
      removeEventListener: (type: string, handler: unknown) => { removed.push([type, handler]) }
    }

    subscribeConnectionStatus(target as unknown as EventTarget, () => true, () => undefined)()

    expect(added.map(([type]) => type)).toEqual(['online', 'offline'])
    expect(removed).toEqual(added)
  })
})
