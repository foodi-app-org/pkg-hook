import { dropWalletMarker, keepWalletMarker, keptWalletMarker, type PaymentAttempt } from './cash-sale-attempt'

const memory = () => {
  const values = new Map<string, string>()

  return { values, get length () { return values.size }, key: (index: number) => [...values.keys()][index] ?? null, getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value) }, removeItem: (key: string) => { values.delete(key) } }
}
const marker = (change: Partial<PaymentAttempt> = {}) => ({ reference: 'T-1', storeId: 's1', actorId: 'a1', sessionId: 'c1', payId: 'p1', kind: 'DIGITAL_WALLET', amountMinor: '9160000', tenderedMinor: null, changeMinor: null, ...change }) as PaymentAttempt

describe('cobro con QR que sobrevive al cierre de la aplicación', () => {
  it('lo recupera el mismo operador en el mismo comercio y nadie más', () => {
    const storage = memory()

    keepWalletMarker(storage, marker())
    expect(keptWalletMarker(storage, 's1', 'a1', 'T-1')?.reference).toBe('T-1')
    expect(keptWalletMarker(storage, 's1', 'a2', 'T-1')).toBeNull()
    expect(keptWalletMarker(storage, 's2', 'a1', 'T-1')).toBeNull()
  })

  it('terminar un cobro no borra otro más nuevo', () => {
    const storage = memory()

    keepWalletMarker(storage, marker({ reference: 'T-2' }))
    dropWalletMarker(storage, marker())
    expect(keptWalletMarker(storage, 's1', 'a1', 'T-2')?.reference).toBe('T-2')
    dropWalletMarker(storage, marker({ reference: 'T-2' }))
    expect(storage.values.size).toBe(0)
  })

  it('descarta un dato ilegible y no bloquea la caja', () => {
    const storage = memory()

    keepWalletMarker(storage, marker({ amountMinor: 'x' }))
    expect(keptWalletMarker(storage, 's1', 'a1', 'T-1')).toBeNull()
    expect(storage.values.size).toBe(0)
  })

  it('guarda varios cobros y solo devuelve el del carrito en pantalla', () => {
    const storage = memory()

    keepWalletMarker(storage, marker({ wallet: true, kind: 'OTHER' }))
    keepWalletMarker(storage, marker({ reference: 'T-2', wallet: true }))
    expect(['T-1', 'T-2', 'T-3', ''].map(reference => keptWalletMarker(storage, 's1', 'a1', reference)?.reference)).toEqual(['T-1', 'T-2', undefined, undefined])
  })
})
