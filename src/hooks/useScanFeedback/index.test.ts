import { SCAN_ERROR_BUZZ, SCANNER_BEEP, SCANNER_BEEP_HZ, scheduleTones } from './index'

const fakeContext = (withLimiter = true) => {
  const oscillators: Array<{ type: string, frequency: { setValueAtTime: jest.Mock }, start: jest.Mock, stop: jest.Mock, connect: jest.Mock }> = []
  const peaks: number[] = []
  const param = () => ({ setValueAtTime: jest.fn(), exponentialRampToValueAtTime: jest.fn() })
  const limiter = { threshold: param(), knee: param(), ratio: param(), attack: param(), release: param(), connect: jest.fn() }
  const gains: Array<{ connect: jest.Mock }> = []
  const ctx = {
    currentTime: 0,
    destination: { name: 'destination' },
    createOscillator: () => {
      const oscillator = { type: 'sine', frequency: { setValueAtTime: jest.fn() }, start: jest.fn(), stop: jest.fn(), connect: jest.fn() }
      oscillators.push(oscillator)
      return oscillator
    },
    createGain: () => {
      const gain = param()
      gain.exponentialRampToValueAtTime.mockImplementation((value: number) => { peaks.push(value) })
      const node = { gain, connect: jest.fn() }
      gains.push(node)
      return node
    },
    createDynamicsCompressor: () => {
      if (!withLimiter) { throw new Error('unsupported') }
      return limiter
    }
  }
  return { ctx: ctx as unknown as AudioContext, oscillators, peaks, limiter, gains }
}

describe('sonido de escaneo', () => {
  it('lectura correcta: una nota aguda, cuadrada y a ganancia máxima, tras un limitador', () => {
    const audio = fakeContext()
    scheduleTones(audio.ctx, SCANNER_BEEP)
    expect(audio.oscillators).toHaveLength(1)
    expect(audio.oscillators[0].type).toBe('square')
    expect(audio.oscillators[0].frequency.setValueAtTime).toHaveBeenCalledWith(SCANNER_BEEP_HZ, 0)
    expect(Math.max(...audio.peaks)).toBe(1)
    expect(audio.gains[0].connect).toHaveBeenCalledWith(audio.limiter)
    expect(audio.oscillators[0].start).toHaveBeenCalledWith(0)
  })

  it('lectura fallida: dos zumbidos graves, distintos del acierto', () => {
    const audio = fakeContext()
    scheduleTones(audio.ctx, SCAN_ERROR_BUZZ)
    expect(audio.oscillators).toHaveLength(2)
    expect(audio.oscillators[1].frequency.setValueAtTime).toHaveBeenCalledWith(220, 0.2)
    expect(SCAN_ERROR_BUZZ.every(tone => tone.freq < SCANNER_BEEP_HZ / 4)).toBe(true)
  })

  it('suena directo a la salida si el navegador no tiene limitador', () => {
    const audio = fakeContext(false)
    scheduleTones(audio.ctx, SCANNER_BEEP)
    expect(audio.gains[0].connect).toHaveBeenCalledWith(audio.ctx.destination)
  })
})
