import { entryOutcome } from './helpers'

const applied = { success: true, message: 'ok', stock: 12 }

describe('resultado de una entrada de inventario', () => {
  it('la respuesta del servidor manda, aplicada o rechazada', () => {
    expect(entryOutcome(applied, undefined)).toBe(applied)
    const refused = { success: false, message: 'Falta el motivo' }
    expect(entryOutcome(refused, [{ message: 'otro' }])).toBe(refused)
  })

  it('sin datos y con un error con código es un rechazo: no se reintenta', () => {
    const result = entryOutcome(null, [{ message: 'Sin permiso', extensions: { code: 'FORBIDDEN' } }])
    expect(result).toEqual({ success: false, message: 'Sin permiso' })
  })

  it.each([
    ['sin respuesta', undefined],
    ['error interno', [{ message: 'boom', extensions: { code: 'INTERNAL_SERVER_ERROR' } }]],
    ['error sin código', [{ message: 'boom' }]]
  ])('%s: no se sabe si se aplicó', (_label, errors) => {
    expect(entryOutcome(null, errors)).toMatchObject({ success: false, unknown: true })
  })
})
