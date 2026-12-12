import { lanBackendUrl } from './index'

describe('lanBackendUrl', () => {
  it('builds the LAN URL with the runtime backend port', () => {
    expect(lanBackendUrl('192.168.1.40', { backendUrl: 'http://localhost:45123', lanEnabled: true }))
      .toEqual({ urlBackend: 'http://192.168.1.40:45123', lanDisabled: false })
  })

  it('returns no URL when the desktop app runs with LAN access disabled', () => {
    expect(lanBackendUrl('192.168.1.40', { backendUrl: 'http://localhost:45123', lanEnabled: false }))
      .toEqual({ urlBackend: null, lanDisabled: true })
  })

  it('keeps the previous behaviour without a desktop runtime (web/dev)', () => {
    expect(lanBackendUrl('192.168.1.40', { backendUrl: 'http://localhost:4000' }))
      .toEqual({ urlBackend: 'http://192.168.1.40:4000', lanDisabled: false })
    expect(lanBackendUrl(null, undefined)).toEqual({ urlBackend: null, lanDisabled: false })
  })
})
