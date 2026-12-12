import { runtimeBackendBase } from './posRuntime'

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
