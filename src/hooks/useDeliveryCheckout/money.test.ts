import { blankDraft, missingMethodMessage, nextDeliverySelection, pendingDeliveryValue, resolveDeliveryDraft, restoreNeedsSelection, RESTORED_DELIVERY_MESSAGE } from './money'

import type { DeliveryMethod } from './types'

const method = (over: Partial<DeliveryMethod> = {}) => ({ id: 'none', code: 'NONE', name: 'Sin domicilio', mode: 'NONE', active: true, revision: 1, defaultFee: '0.00', allowFeeOverride: false, ...over }) as unknown as DeliveryMethod
const CATALOG = [method({ id: 'own', code: 'PROPIO', mode: 'MERCHANT', defaultFee: null, allowFeeOverride: true }), method()]

describe('resolveDeliveryDraft', () => {
  it('sin modalidad elegida usa «Sin domicilio» (NONE)', () => {
    expect(resolveDeliveryDraft(blankDraft(), CATALOG)).toEqual({ ...blankDraft(), methodId: 'none', customerFee: '0.00' })
  })
  it('respeta la modalidad elegida', () => {
    const draft = { ...blankDraft(), methodId: 'own', customerFee: '5000' }
    expect(resolveDeliveryDraft(draft, CATALOG)).toBe(draft)
  })
  it('una modalidad guardada que ya no está en el catálogo no se reemplaza en silencio', () => {
    const draft = { ...blankDraft(), methodId: 'borrada' }
    expect(resolveDeliveryDraft(draft, CATALOG)).toBe(draft)
  })
  it('sin NONE en el catálogo deja la selección vacía', () => {
    expect(resolveDeliveryDraft(blankDraft(), [CATALOG[0]])).toEqual(blankDraft())
  })
})

describe('resolveDeliveryDraft con selección requerida', () => {
  it('no asume «Sin domicilio» si la orden retomada cobraba domicilio', () => {
    expect(resolveDeliveryDraft(blankDraft(), CATALOG, true)).toEqual(blankDraft())
  })
  it('una modalidad elegida se respeta aunque se haya exigido selección', () => {
    const draft = { ...blankDraft(), methodId: 'own', customerFee: '5000' }
    expect(resolveDeliveryDraft(draft, CATALOG, true)).toBe(draft)
  })
})

describe('restoreNeedsSelection', () => {
  it.each(['5000,00', '5.000,00', '0,01', '5000', 5000, '0.5'])('domicilio cobrado %p sin modalidad exige elegir', valueDelivery => {
    expect(restoreNeedsSelection({ valueDelivery })).toBe(true)
  })
  it.each(['0', '', '0,00', '  ', undefined, null, 0])('sin domicilio cobrado (%p) se retoma con NONE', valueDelivery => {
    expect(restoreNeedsSelection({ valueDelivery })).toBe(false)
  })
  it('un importe ilegible no se asume cero', () => {
    expect(restoreNeedsSelection({ valueDelivery: 'abc' })).toBe(true)
    expect(restoreNeedsSelection({ valueDelivery: '-5000' })).toBe(true)
  })
  it('con modalidad guardada no exige elegir aunque haya domicilio', () => {
    expect(restoreNeedsSelection({ deliveryDraft: { ...blankDraft(), methodId: 'own' }, valueDelivery: '5000,00' })).toBe(false)
  })
  it('un borrador guardado sin modalidad no basta', () => {
    expect(restoreNeedsSelection({ deliveryDraft: blankDraft(), valueDelivery: '5000,00' })).toBe(true)
  })
})

describe('pendingDeliveryValue', () => {
  it('con modalidad pendiente conserva el domicilio guardado', () => {
    expect(pendingDeliveryValue({ requireSelection: true, posCharge: 0, savedValue: '5000,00' })).toBe('5000,00')
  })
  it('con modalidad confirmada guarda el cargo cotizado con coma decimal', () => {
    expect(pendingDeliveryValue({ requireSelection: false, posCharge: 5000.5, savedValue: '9000,00' })).toBe('5000,5')
    expect(pendingDeliveryValue({ requireSelection: false, posCharge: 0, savedValue: '5000,00' })).toBe('0')
  })
  it('re-parquear sin elegir y retomar sigue exigiendo selección', () => {
    const restored = nextDeliverySelection({ draft: blankDraft(), requireSelection: false }, { type: 'restore', saved: null, requireSelection: restoreNeedsSelection({ valueDelivery: '5000,00' }) })
    const valueDelivery = pendingDeliveryValue({ requireSelection: restored.requireSelection, posCharge: 0, savedValue: '5000,00' })
    expect(restoreNeedsSelection({ deliveryDraft: restored.draft, valueDelivery })).toBe(true)
  })
})

describe('nextDeliverySelection', () => {
  const required = nextDeliverySelection({ draft: blankDraft(), requireSelection: false }, { type: 'restore', saved: null, requireSelection: true })
  it('restore sin modalidad exige elegir y bloquea con el aviso de domicilio', () => {
    expect(required).toEqual({ draft: blankDraft(), requireSelection: true })
    expect(resolveDeliveryDraft(required.draft, CATALOG, required.requireSelection).methodId).toBe('')
    expect(missingMethodMessage(required.requireSelection)).toBe(RESTORED_DELIVERY_MESSAGE)
    expect(missingMethodMessage(false)).toBe('Selecciona una modalidad de entrega')
  })
  it('restore con modalidad guardada no exige elegir', () => {
    const saved = { ...blankDraft(), methodId: 'own', customerFee: '5000' }
    expect(nextDeliverySelection(required, { type: 'restore', saved, requireSelection: true })).toEqual({ draft: saved, requireSelection: false })
  })
  it('select limpia el requisito', () => {
    expect(nextDeliverySelection(required, { type: 'select', method: CATALOG[1] })).toEqual({ draft: { ...blankDraft(), methodId: 'none', customerFee: '0.00' }, requireSelection: false })
  })
  it('reset limpia el requisito', () => {
    expect(nextDeliverySelection(required, { type: 'reset' })).toEqual({ draft: blankDraft(), requireSelection: false })
  })
  it('edit con modalidad elegida limpia el requisito; sin modalidad lo conserva', () => {
    const own = { ...blankDraft(), methodId: 'own' }
    expect(nextDeliverySelection(required, { type: 'edit', draft: own, field: 'customerFee', value: '7000' })).toEqual({ draft: { ...own, customerFee: '7000' }, requireSelection: false })
    expect(nextDeliverySelection(required, { type: 'edit', draft: blankDraft(), field: 'providerName', value: 'x' }).requireSelection).toBe(true)
  })
})
