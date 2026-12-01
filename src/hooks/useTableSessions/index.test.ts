import { activityAction, floorReloadEvent, requestKeyFor } from './index'

describe('floorReloadEvent', () => {
  it.each(['TABLE_LINKED', 'TABLE_UNLINKED', 'TABLE_SESSIONS_MERGED', 'TABLE_ITEMS_MOVED'])('%s reloads the floor', type => {
    expect(floorReloadEvent(type)).toBe(true)
  })

  it.each(['TABLE_SESSION_OPENED', 'TABLE_SESSION_CLOSED', 'TABLE_SESSION_TRANSFERRED', 'READY'])('%s does not', type => {
    expect(floorReloadEvent(type)).toBe(false)
  })
})

describe('activityAction — orden real del manejador de tiempo real', () => {
  const event = (eventType: string, sessionId: string | null, version: number | null) => ({ eventType, sessionId, version }) as never

  it('un evento de grupo con versión vieja igual recarga el salón (va antes del filtro de versión)', () => {
    const versions = new Map([['s1', 5]])
    expect(activityAction(event('TABLE_LINKED', 's1', 5), versions)).toBe('reload')
    expect(activityAction(event('TABLE_UNLINKED', 's1', 3), versions)).toBe('reload')
    // Group events do not move the version: the next real change of the tab still applies.
    expect(versions.get('s1')).toBe(5)
  })

  it('un cambio normal más viejo se descarta y uno nuevo reconcilia la cuenta', () => {
    const versions = new Map([['s1', 5]])
    expect(activityAction(event('TABLE_ORDER_ADDED', 's1', 5), versions)).toBe('skip')
    expect(activityAction(event('TABLE_ORDER_ADDED', 's1', 6), versions)).toBe('reconcile')
    expect(versions.get('s1')).toBe(6)
  })

  it('traslados, reasignaciones y eventos sin cuenta recargan; venta directa sin cuenta se ignora', () => {
    const versions = new Map<string, number>()
    expect(activityAction(event('TABLE_SESSION_TRANSFERRED', 's2', 1), versions)).toBe('reload')
    expect(activityAction(event('TABLE_SESSION_ASSIGNED', 's3', 1), versions)).toBe('reload')
    expect(activityAction(event('TABLE_CATALOG_CHANGED', null, null), versions)).toBe('reload')
    expect(activityAction(event('TABLE_SALE_REGISTERED', null, null), versions)).toBe('skip')
  })
})

describe('requestKeyFor: reintento idempotente de open/addItems', () => {
  it('usa la clave del intento del llamador; sin ella genera una nueva por llamada', () => {
    expect(requestKeyFor({ requestKey: 'pos-1' })).toBe('pos-1')
    const a = requestKeyFor({})
    expect(a).toMatch(/^tbl-/)
    expect(requestKeyFor({})).not.toBe(a)
  })
})
