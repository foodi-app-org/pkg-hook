import { whatsappLiveChange } from './liveStatus'

describe('whatsappLiveChange', () => {
  it('estado y QR del panel piden refrescar', () => {
    expect(whatsappLiveChange(JSON.stringify({ event: 'status', status: 'ready' }))).toBe('status')
    expect(whatsappLiveChange(JSON.stringify({ event: 'qr', qr: 'X', status: 'qr_pending' }))).toBe('qr')
  })

  it('otros eventos, JSON inválido o binarios se ignoran', () => {
    expect(whatsappLiveChange(JSON.stringify({ event: 'messages:stats', stats: {} }))).toBeNull()
    expect(whatsappLiveChange(JSON.stringify({ event: 'campaign:done' }))).toBeNull()
    expect(whatsappLiveChange('{no json')).toBeNull()
    expect(whatsappLiveChange('null')).toBeNull()
    expect(whatsappLiveChange(new ArrayBuffer(2))).toBeNull()
  })
})
