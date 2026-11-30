import { toStoreTableResult } from './useStoreTableManager'

describe('toStoreTableResult', () => {
  it('agrupa errores por campo', () => {
    expect(toStoreTableResult({ success: false, message: 'Ya existe', code: 'TABLE_NAME_TAKEN', errors: [{ path: ['tableName'], message: 'Ese nombre ya está en uso' }] }))
      .toEqual({ success: false, message: 'Ya existe', code: 'TABLE_NAME_TAKEN', fieldErrors: { tableName: 'Ese nombre ya está en uso' } })
  })
  it('sin respuesta: fallo con mensaje genérico', () => {
    expect(toStoreTableResult(null)).toMatchObject({ success: false, message: 'No fue posible guardar la mesa', fieldErrors: {} })
  })
})
