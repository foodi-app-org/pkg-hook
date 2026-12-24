import { notifyCatalogUnitsUpdated, onCatalogUnitsUpdated } from './cache'
import { parseUpdatedUnits, publishCatalogUnitsUpdated, subscribeCatalogUnitsUpdated } from './catalog-broadcast'

/** BroadcastChannel en memoria: entrega a los demás canales del mismo nombre (no al emisor). */
class FakeChannel {
  static open: FakeChannel[] = []
  onmessage: ((event: { data: unknown }) => void) | null = null
  /**
   * Abre un canal simulado.
   * @param name Nombre del canal.
   */
  constructor (public name: string) { FakeChannel.open.push(this) }
  /**
   * Entrega el mensaje a los demás canales del mismo nombre.
   * @param data Mensaje enviado.
   */
  postMessage (data: unknown): void {
    for (const other of FakeChannel.open) if (other !== this && other.name === this.name) other.onmessage?.({ data })
  }
  /**
   * Cierra el canal simulado.
   */
  close (): void { FakeChannel.open = FakeChannel.open.filter(channel => channel !== this) }
}

describe('catalog-broadcast', () => {
  const globals = globalThis as { BroadcastChannel?: unknown, window?: unknown }
  const original = globals.BroadcastChannel
  // Entorno node: una ventana mínima con EventTarget/CustomEvent nativos.
  beforeAll(() => { globals.window = new EventTarget() })
  beforeEach(() => { FakeChannel.open = []; globals.BroadcastChannel = FakeChannel })
  afterAll(() => { globals.BroadcastChannel = original; delete globals.window })

  it('entrega a esta ventana y a las demás pestañas', () => {
    const listener = jest.fn()
    const unsubscribe = subscribeCatalogUnitsUpdated(listener)
    publishCatalogUnitsUpdated([{ unitType: 'PRODUCT', unitId: 'p1' }])
    // Una vez por el evento de la ventana y otra por el canal (otra pestaña recibiría solo la del canal).
    expect(listener).toHaveBeenCalledWith([{ unitType: 'PRODUCT', unitId: 'p1' }])
    expect(listener).toHaveBeenCalledTimes(2)
    unsubscribe()
    publishCatalogUnitsUpdated([{ unitType: 'PRODUCT', unitId: 'p1' }])
    expect(listener).toHaveBeenCalledTimes(2)
    expect(FakeChannel.open).toHaveLength(0)
  })

  it('sin BroadcastChannel sigue avisando en la misma ventana', () => {
    (globalThis as { BroadcastChannel?: unknown }).BroadcastChannel = undefined
    const listener = jest.fn()
    const unsubscribe = subscribeCatalogUnitsUpdated(listener)
    publishCatalogUnitsUpdated([{ unitType: 'PRODUCT', unitId: 'p1' }])
    expect(listener).toHaveBeenCalledTimes(1)
    unsubscribe()
  })

  it('descarta mensajes sin la forma esperada y no publica vacío', () => {
    expect(parseUpdatedUnits(null)).toEqual([])
    expect(parseUpdatedUnits({ units: 'x' })).toEqual([])
    expect(parseUpdatedUnits({ units: [{ unitType: 'PRODUCT' }, { unitType: 1, unitId: 'a' }, { unitType: 'PRODUCT', unitId: 7 }] }))
      .toEqual([{ unitType: 'PRODUCT', unitId: '7' }])
    const listener = jest.fn()
    const unsubscribe = subscribeCatalogUnitsUpdated(listener)
    publishCatalogUnitsUpdated([])
    expect(listener).not.toHaveBeenCalled()
    unsubscribe()
  })
})

describe('onCatalogUnitsUpdated', () => {
  it('avisa a los oyentes; un oyente que falla no corta a los demás; vacío no avisa', () => {
    const broken = jest.fn(() => { throw new Error('x') })
    const ok = jest.fn()
    const offBroken = onCatalogUnitsUpdated(broken)
    const offOk = onCatalogUnitsUpdated(ok)
    notifyCatalogUnitsUpdated([{ unitType: 'PRODUCT', unitId: 'p1' }])
    notifyCatalogUnitsUpdated([])
    expect(ok).toHaveBeenCalledTimes(1)
    offBroken(); offOk()
    notifyCatalogUnitsUpdated([{ unitType: 'PRODUCT', unitId: 'p1' }])
    expect(ok).toHaveBeenCalledTimes(1)
  })
})
