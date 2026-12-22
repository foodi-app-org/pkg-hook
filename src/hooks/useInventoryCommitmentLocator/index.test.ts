import { isUnsupportedLocatorMetadata } from './index'
import { shouldRefetchOnRevision, type LocatorRevisionState } from './index'

const open = (revision: string | null, unitId = 'p1'): LocatorRevisionState => ({ skip: false, unitId, unitType: 'PRODUCT', revision })
const closed = (revision: string | null): LocatorRevisionState => ({ skip: true, unitId: null, unitType: 'PRODUCT', revision })

describe('shouldRefetchOnRevision', () => {
  it('cerrado (sin unitId): nunca refetch', () => {
    expect(shouldRefetchOnRevision(closed(null), closed('r1'))).toBe(false)
  })
  it('al abrir (skip -> abierto con revision nueva): sin refetch, basta el fetch automático', () => {
    expect(shouldRefetchOnRevision(closed(null), open('r1'))).toBe(false)
  })
  it('primer render abierto: sin refetch', () => {
    expect(shouldRefetchOnRevision(open('r1'), open('r1'))).toBe(false)
  })
  it('abierto y cambia la revision: refetch', () => {
    expect(shouldRefetchOnRevision(open('r1'), open('r2'))).toBe(true)
  })
  it('al cerrar aunque cambie la revision: sin refetch', () => {
    expect(shouldRefetchOnRevision(open('r1'), closed('r2'))).toBe(false)
  })
  it('cambio de unidad abierta: sin refetch (cambian las variables y ya hay fetch automático)', () => {
    expect(shouldRefetchOnRevision(open('r1', 'p1'), open('r2', 'p2'))).toBe(false)
    expect(shouldRefetchOnRevision(open('r1'), { ...open('r2'), unitType: 'EXTRA' })).toBe(false)
  })
  it('reabrir el mismo producto: sin refetch manual (network-only vuelve a la red)', () => {
    expect(shouldRefetchOnRevision(closed('r1'), open('r1'))).toBe(false)
  })
})

describe('shouldRefetchOnEvent', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { shouldRefetchOnEvent } = require('./index') as typeof import('./index')
  const unit = { unitType: 'PRODUCT', unitId: 'p-1' }

  it('refetch solo si el evento toca su unidad o es una resincronización', () => {
    expect(shouldRefetchOnEvent({ kind: 'CHANGE', units: [{ unitType: 'PRODUCT', unitId: 'p-1' }] }, unit)).toBe(true)
    expect(shouldRefetchOnEvent({ kind: 'READY', units: [] }, unit)).toBe(true)
    expect(shouldRefetchOnEvent({ kind: 'CHANGE', units: [{ unitType: 'EXTRA', unitId: 'p-1' }] }, unit)).toBe(false)
    expect(shouldRefetchOnEvent({ kind: 'CHANGE', units: [{ unitType: 'PRODUCT', unitId: 'p-2' }] }, unit)).toBe(false)
  })
})

describe('compatibilidad con esquemas anteriores', () => {
  const missing = { message: 'Cannot query field "createdAt" on type "InventoryCommitmentLocationDetail".' }

  it('detecta la validación GraphQL aunque Apollo la entregue por HTTP 400', () => {
    expect(isUnsupportedLocatorMetadata({ graphQLErrors: [missing] })).toBe(true)
    expect(isUnsupportedLocatorMetadata({ networkError: { result: { errors: [missing] } } })).toBe(true)
  })

  it('no encubre errores de conexión, permisos ni otro campo inválido', () => {
    expect(isUnsupportedLocatorMetadata({ networkError: new Error('timeout') })).toBe(false)
    expect(isUnsupportedLocatorMetadata({ graphQLErrors: [missing, { message: 'Forbidden' }] })).toBe(false)
    expect(isUnsupportedLocatorMetadata({ graphQLErrors: [{ message: 'Cannot query field "createdAt" on type "User".' }] })).toBe(false)
  })
})

describe('servidor anterior sin «held»', () => {
  const failure = (message: string) => ({ graphQLErrors: [{ message }] })
  it('vuelve a la consulta anterior; otro campo desconocido no', () => {
    expect(isUnsupportedLocatorMetadata(failure('Cannot query field "held" on type "InventoryCommitmentLocator".'))).toBe(true)
    expect(isUnsupportedLocatorMetadata(failure('Cannot query field "channel" on type "InventoryCommitmentLocationDetail".'))).toBe(true)
    expect(isUnsupportedLocatorMetadata(failure('Cannot query field "otro" on type "InventoryCommitmentLocator".'))).toBe(false)
  })
})
