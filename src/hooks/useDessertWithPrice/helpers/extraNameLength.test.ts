import {
  getExtraNameLengthError,
  hasInvalidExtraNameLength,
  markEmptyRequiredFields
} from './index'

describe('longitud del nombre del complemento', () => {
  it('rechaza nombres de menos de 2 caracteres', () => {
    expect(getExtraNameLengthError('a')).toMatch(/al menos 2/)
    expect(getExtraNameLengthError(' a ')).toMatch(/al menos 2/)
  })

  it('rechaza nombres de más de 255 caracteres', () => {
    expect(getExtraNameLengthError('a'.repeat(256))).toMatch(/255/)
  })

  it('acepta los límites y delega el vacío a la validación de requerido', () => {
    expect(getExtraNameLengthError('ab')).toBeNull()
    expect(getExtraNameLengthError('a'.repeat(255))).toBeNull()
    expect(getExtraNameLengthError('')).toBeNull()
  })

  it('solo evalúa las líneas nuevas (sin exPid)', () => {
    expect(hasInvalidExtraNameLength([{ extraName: 'a', exPid: 'saved' }])).toBe(false)
    expect(hasInvalidExtraNameLength([{ extraName: 'a' }])).toBe(true)
  })

  it('marca errorName con el mensaje de longitud', () => {
    let state = { Lines: [{ extraName: 'a', extraPrice: 100 }, { extraName: 'Queso', extraPrice: 100 }] }
    const invalid = markEmptyRequiredFields((updater: (prev: typeof state) => typeof state) => {
      state = updater(state)
    })

    expect(invalid).toEqual([0])
    expect(state.Lines[0]).toMatchObject({ error: true, errorName: true, errorPrice: false })
    expect(state.Lines[1]).toMatchObject({ error: false, errorName: false })
  })
})
