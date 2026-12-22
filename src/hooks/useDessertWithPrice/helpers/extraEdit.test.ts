import { buildExtraEdit, matchesRead } from './index'

const read = { exPid: 'queso', extraName: 'Queso', extraPrice: 2000, manageStock: true, stock: 5 }

describe('buildExtraEdit', () => {
  it('cambiar solo el precio no envía la existencia: no reingresa lo vendido', () => {
    expect(buildExtraEdit('queso', { ...read, extraPrice: '2500' }, read)).toEqual({ exPid: 'queso', extraPrice: 2500, expectedPrice: 2000 })
  })

  it('con existencia 0 no inventa una unidad', () => {
    const empty = { ...read, stock: 0 }
    expect(buildExtraEdit('queso', { ...empty, extraName: 'Queso azul' }, empty)).toEqual({ exPid: 'queso', extraName: 'Queso azul', expectedName: 'Queso' })
  })

  it('subir la existencia envía el objetivo y lo que la persona vio', () => {
    expect(buildExtraEdit('queso', { ...read, stock: 10 }, read)).toEqual({ exPid: 'queso', stock: 10, expectedStock: 5 })
  })

  it('apagar el control no envía existencia', () => {
    expect(buildExtraEdit('queso', { ...read, manageStock: false }, read)).toEqual({ exPid: 'queso', manageStock: false })
  })

  it('una línea que ya no coincide con la última lectura conserva la anterior como base', () => {
    expect(matchesRead({ ...read, extraPrice: '2000' }, read)).toBe(true)
    expect(matchesRead(read, { ...read, extraPrice: 2500 })).toBe(false)
  })
})
