import { createElement } from 'react'
import { renderToString } from 'react-dom/server'

import { useStore } from './index'

const mockStore = { idStore: 's1', storeName: 'Mi tienda' }

// El paquete prueba en Node, sin DOM: se recogen los efectos del render y se ejecutan una vez al terminar.
const mockEffects: Array<() => void> = []
jest.mock('react', () => ({ ...jest.requireActual('react'), useEffect: (effect: () => void) => { mockEffects.push(effect) } }))
jest.mock('@apollo/client', () => ({
  ...jest.requireActual('@apollo/client'),
  // Cada lectura entrega otro objeto con los mismos valores, como una relectura del servidor.
  useQuery: () => ({ data: { get getStore() { return { ...mockStore } }, getOneStore: null }, loading: false, error: undefined, refetch: jest.fn() }),
  useApolloClient: () => ({})
}))
jest.mock('../useLogout', () => ({ useLogout: () => ({ onClickLogout: jest.fn(), loading: false }) }))

// Monta el hook y ejecuta sus efectos `runs` veces.
const mount = (callback: jest.Mock, runs = 1) => {
  mockEffects.length = 0
  const Probe = () => { useStore({ callback }); return null }
  renderToString(createElement(Probe))
  const silence = jest.spyOn(console, 'error').mockImplementation(() => undefined) // setState tras el render de servidor
  for (let run = 0; run < runs; run++) { mockEffects.forEach(effect => { effect() }) }
  silence.mockRestore()
}

describe('useStore', () => {
  it('entrega la tienda leída al callback', () => {
    const callback = jest.fn()
    mount(callback)
    expect(callback).toHaveBeenCalledTimes(1)
    expect(callback).toHaveBeenCalledWith(expect.objectContaining(mockStore))
  })

  it('la misma tienda releída llama al callback una sola vez', () => {
    const callback = jest.fn()
    mount(callback, 2)
    expect(callback).toHaveBeenCalledTimes(1)
  })
})
