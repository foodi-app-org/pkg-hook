import { createRefreshGate } from './refreshGate'

describe('createRefreshGate', () => {
  it('deja pasar la primera y bloquea dentro del intervalo', () => {
    const gate = createRefreshGate(1000)
    expect(gate.tryAcquire('a', 0)).toBe(true)
    expect(gate.tryAcquire('a', 999)).toBe(false)
    expect(gate.tryAcquire('a', 1000)).toBe(true)
  })
  it('las claves son independientes', () => {
    const gate = createRefreshGate(1000)
    expect(gate.tryAcquire('a', 0)).toBe(true)
    expect(gate.tryAcquire('b', 1)).toBe(true)
  })
  it('reset libera una clave o todas', () => {
    const gate = createRefreshGate(1000)
    gate.tryAcquire('a', 0); gate.tryAcquire('b', 0)
    gate.reset('a')
    expect(gate.tryAcquire('a', 1)).toBe(true)
    expect(gate.tryAcquire('b', 1)).toBe(false)
    gate.reset()
    expect(gate.tryAcquire('b', 2)).toBe(true)
  })
})
