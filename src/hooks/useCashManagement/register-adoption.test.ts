import { ownShiftRegisterToAdopt, type AdoptableRegister } from './register-adoption'

const register = (id: string, availability: AdoptableRegister['availability'], active = true): AdoptableRegister => ({ id, active, availability })

describe('ownShiftRegisterToAdopt', () => {
  const registers = [register('caja-1', 'AVAILABLE'), register('caja-2', 'OWN_SHIFT'), register('caja-3', 'OCCUPIED')]

  it('sin selección adopta la caja OWN_SHIFT activa', () => {
    expect(ownShiftRegisterToAdopt(registers, '', false)).toBe('caja-2')
  })

  it('una selección recordada (no manual) en otra caja se reemplaza por el turno propio', () => {
    expect(ownShiftRegisterToAdopt(registers, 'caja-1', false)).toBe('caja-2')
  })

  it('una selección manual a otra caja no se pisa', () => {
    expect(ownShiftRegisterToAdopt(registers, 'caja-1', true)).toBeNull()
    expect(ownShiftRegisterToAdopt(registers, 'caja-3', true)).toBeNull()
  })

  it('la selección que ya es OWN_SHIFT no cambia (manual o no, aunque haya otra OWN_SHIFT antes)', () => {
    expect(ownShiftRegisterToAdopt(registers, 'caja-2', false)).toBeNull()
    expect(ownShiftRegisterToAdopt(registers, 'caja-2', true)).toBeNull()
    const two = [register('caja-a', 'OWN_SHIFT'), register('caja-b', 'OWN_SHIFT')]
    expect(ownShiftRegisterToAdopt(two, 'caja-b', false)).toBeNull()
  })

  it('sin OWN_SHIFT no adopta', () => {
    const none = [register('caja-1', 'AVAILABLE'), register('caja-3', 'OCCUPIED'), register('caja-4', null)]
    expect(ownShiftRegisterToAdopt(none, '', false)).toBeNull()
    expect(ownShiftRegisterToAdopt(none, 'caja-1', false)).toBeNull()
    expect(ownShiftRegisterToAdopt([], '', false)).toBeNull()
  })

  it('una OWN_SHIFT inactiva no se adopta, y una selección inactiva OWN_SHIFT no impide adoptar la activa', () => {
    expect(ownShiftRegisterToAdopt([register('caja-1', 'AVAILABLE'), register('caja-2', 'OWN_SHIFT', false)], '', false)).toBeNull()
    expect(ownShiftRegisterToAdopt([register('caja-2', 'OWN_SHIFT', false), register('caja-5', 'OWN_SHIFT')], 'caja-2', false)).toBe('caja-5')
  })

  it('una selección manual vacía sí adopta', () => {
    expect(ownShiftRegisterToAdopt(registers, '', true)).toBe('caja-2')
  })
})
