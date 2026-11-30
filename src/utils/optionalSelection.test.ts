import {
  describeSelectionRule,
  findSelectionError,
  getListSetupError,
  resolveSelectionRule,
  toggleWithinRule
} from './optionalSelection'

const group = (checks: boolean[], rule: { min?: number, max: number, required?: number }) => ({
  OptionalProName: 'Salsas',
  numbersOptionalOnly: rule.max,
  numbersOptionalMin: rule.min,
  required: rule.required,
  ExtProductFoodsSubOptionalAll: checks.map(check => ({ check }))
})

describe('resolveSelectionRule', () => {
  it('infiere el mínimo de required en datos antiguos', () => {
    expect(resolveSelectionRule({ max: 3, required: 1 })).toEqual({ min: 1, max: 3, required: true })
    expect(resolveSelectionRule({ max: 3, required: 0 })).toEqual({ min: 0, max: 3, required: false })
  })

  it('dato antiguo: required=1 con mínimo 0 equivale a mínimo 1', () => {
    expect(resolveSelectionRule({ min: 0, max: 5, required: 1 })).toEqual({ min: 1, max: 5, required: true })
  })

  it('acota mínimo al máximo y máximo a >= 1', () => {
    expect(resolveSelectionRule({ min: 5, max: 2 })).toEqual({ min: 2, max: 2, required: true })
    expect(resolveSelectionRule({ min: 0, max: 0 }).max).toBe(1)
  })
})

describe('describeSelectionRule', () => {
  it('describe cada caso', () => {
    expect(describeSelectionRule({ min: 0, max: 3 })).toBe('Elige hasta 3 opciones.')
    expect(describeSelectionRule({ min: 1, max: 1 })).toBe('Elige 1 opción.')
    expect(describeSelectionRule({ min: 1, max: 3 })).toBe('Elige entre 1 y 3 opciones.')
  })
})

describe('findSelectionError', () => {
  it('exige el mínimo y respeta el máximo', () => {
    expect(findSelectionError([group([false, false], { min: 1, max: 2 })])).toContain('al menos 1')
    expect(findSelectionError([group([true, false], { min: 1, max: 2 })])).toBeNull()
    expect(findSelectionError([group([true, true, true], { min: 0, max: 2 })])).toContain('máximo 2')
  })

  it('POS flexible: sin enforceMinimum solo valida el máximo', () => {
    expect(findSelectionError([group([false, false], { min: 1, max: 2 })], { enforceMinimum: false })).toBeNull()
    expect(findSelectionError([group([true, true, true], { min: 1, max: 2 })], { enforceMinimum: false })).toContain('máximo 2')
  })

  it('listas opcionales no bloquean', () => {
    expect(findSelectionError([group([false], { min: 0, max: 2 })])).toBeNull()
  })
})

describe('toggleWithinRule', () => {
  it('con máximo 1 reemplaza la selección (radio)', () => {
    const { subs, blocked } = toggleWithinRule(group([true, false], { max: 1 }), 1)
    expect(blocked).toBe(false)
    expect(subs.map(sub => sub?.check)).toEqual([false, true])
  })

  it('con máximo > 1 lleno bloquea, y desmarcar siempre funciona', () => {
    expect(toggleWithinRule(group([true, true, false], { max: 2 }), 2).blocked).toBe(true)
    expect(toggleWithinRule(group([true, true, false], { max: 2 }), 0).subs[0]?.check).toBe(false)
  })
})

describe('getListSetupError', () => {
  it('pide opciones suficientes para el mínimo, sin tope por el máximo', () => {
    expect(getListSetupError('Salsas', 0, { min: 0 })).toContain('Agrega opciones')
    expect(getListSetupError('Salsas', 1, { min: 2 })).toContain('al menos 2')
    expect(getListSetupError('Salsas', 5, { min: 1 })).toBeNull()
  })
})
