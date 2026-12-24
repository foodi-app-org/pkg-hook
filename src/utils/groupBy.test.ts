import { groupBy } from './groupBy'

describe('groupBy', () => {
  it('groups by the property and keeps the order of the items', () => {
    const items = [{ id: 1, status: 'READY' }, { id: 2, status: 'NEW' }, { id: 3, status: 'READY' }]
    expect(groupBy(items, 'status')).toEqual({ READY: [items[0], items[2]], NEW: [items[1]] })
  })

  it('keeps the same references: nothing is copied', () => {
    const item = { status: 'NEW' }
    expect(groupBy([item], 'status').NEW[0]).toBe(item)
  })

  it('without items there are no groups', () => {
    expect(groupBy([], 'status' as never)).toEqual({})
    expect(groupBy(undefined, 'status' as never)).toEqual({})
  })

  it('an order without status is not lost', () => {
    expect(groupBy([{ status: undefined }, { status: null }], 'status')).toEqual({ undefined: [{ status: undefined }], null: [{ status: null }] })
  })

  it('accepts values that match names every object inherits', () => {
    const items = ['constructor', '__proto__', 'constructor'].map(status => ({ status }))
    const groups = groupBy(items, 'status')
    expect(groups.constructor).toHaveLength(2)
    expect(Object.keys(groups)).toEqual(['constructor', '__proto__'])
  })
})
