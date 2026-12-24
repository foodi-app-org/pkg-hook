import { parseConfigurationChange, publishConfigurationChanged, subscribeConfigurationChanged } from './configuration-broadcast'

/** Canal en memoria: entrega a las demás instancias con el mismo nombre, nunca al emisor. */
class FakeChannel {
  static open: FakeChannel[] = []
  onmessage: ((event: { data: unknown }) => void) | null = null
  /**
   * Abre un canal simulado.
   * @param name Nombre del canal.
   */
  constructor (readonly name: string) { FakeChannel.open.push(this) }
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

describe('difusión de cambios de ajustes entre pestañas', () => {
  const globals = globalThis as unknown as { window?: unknown, BroadcastChannel?: unknown }
  beforeEach(() => { FakeChannel.open = []; globals.window = globals.window ?? {}; globals.BroadcastChannel = FakeChannel })
  afterEach(() => { delete globals.BroadcastChannel })

  it('otra pestaña recibe el ámbito y el componente, sin el valor', () => {
    const listener = jest.fn()
    const stop = subscribeConfigurationChanged(listener)
    publishConfigurationChanged({ scope: 'STORE', componentName: 'StoreSettings', value: 'UP' } as never)
    expect(listener).toHaveBeenCalledWith({ scope: 'STORE', componentName: 'StoreSettings' })
    stop()
    publishConfigurationChanged({ scope: 'STORE', componentName: 'StoreSettings' })
    expect(listener).toHaveBeenCalledTimes(1)
    expect(FakeChannel.open).toHaveLength(0)
  })

  it('descarta mensajes mal formados', () => {
    const listener = jest.fn()
    subscribeConfigurationChanged(listener)
    for (const data of [null, 'x', {}, { scope: 'STORE' }, { scope: '', componentName: 'A' }, { scope: 1, componentName: 'A' }]) {
      FakeChannel.open[0].onmessage?.({ data })
      expect(parseConfigurationChange(data)).toBeNull()
    }
    expect(listener).not.toHaveBeenCalled()
  })

  it('sin BroadcastChannel no falla', () => {
    delete globals.BroadcastChannel
    expect(() => { publishConfigurationChanged({ scope: 'STORE', componentName: 'StoreSettings' }) }).not.toThrow()
    expect(() => { subscribeConfigurationChanged(jest.fn())() }).not.toThrow()
  })
})
