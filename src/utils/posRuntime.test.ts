import { cookieSecure, runtimeBackendBase } from './posRuntime'

describe('runtimeBackendBase', () => {
  it('uses the desktop runtime URL', () => {
    expect(runtimeBackendBase('http://localhost:4000', { backendUrl: 'http://localhost:45123/', lanEnabled: false })).toBe('http://localhost:45123')
  })

  it('never falls back to the build-time URL on the desktop when the backend is unavailable', () => {
    expect(runtimeBackendBase('http://localhost:4000', { backendUrl: null, lanEnabled: false })).toBe('')
    expect(runtimeBackendBase('http://localhost:4000', { backendUrl: null, lanEnabled: true })).toBe('')
  })

  it('keeps the build-time fallback on web/dev', () => {
    expect(runtimeBackendBase('http://localhost:4000/', { backendUrl: null, lanEnabled: null })).toBe('http://localhost:4000')
    expect(runtimeBackendBase('http://localhost:4000', undefined)).toBe('http://localhost:4000')
    expect(runtimeBackendBase(undefined, undefined)).toBe('')
  })
})

describe('cookieSecure', () => {
  it('sigue al protocolo de la página, no a NODE_ENV', () => {
    expect(cookieSecure(undefined, 'https:')).toBe(true)
    expect(cookieSecure(undefined, 'http:')).toBe(false)
    expect(cookieSecure({ lanEnabled: true }, 'http:')).toBe(false)
    expect(cookieSecure(undefined, undefined)).toBe(false)
  })

  it('nunca Secure en un host que también se sirve por http', () => {
    // El https de la red local convive con la dirección http del mismo equipo.
    expect(cookieSecure({ cookieSecure: false }, 'https:')).toBe(false)
    expect(cookieSecure({ cookieSecure: true }, 'https:')).toBe(true)
    expect(cookieSecure({ cookieSecure: true }, 'http:')).toBe(false)
  })
})
