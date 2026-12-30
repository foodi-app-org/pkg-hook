import { type ApolloError, type DocumentNode, useApolloClient, useQuery } from '@apollo/client'
import { useCallback, useEffect, useRef, useState } from 'react'

import { newConfirmationId } from './confirmation-id'
import { CONFIRM_WALLET_MANUAL_PAYMENT, NEXT_WALLET_QR, REFRESH_WALLET_CHECKOUT, RELEASE_WALLET_CHECKOUT, RETRY_WALLET_SETTLEMENT, START_WALLET_CHECKOUT, WALLET_CHECKOUT, WALLET_PAYMENT_SETUP } from './queries'

import type { WalletCheckout, WalletManualPayment, WalletMode, WalletPaymentSetup } from './types'

/** Solo se lee la base local: quien consulta al proveedor es el servidor, aunque esta pantalla se cierre. */
export const WALLET_POLL_MS = 2500
export const SETUP_RETRY_MS = 10_000
/** Un rechazo siempre lanza: el cliente usa `errorPolicy: 'all'` y lo entregaría como si hubiera respuesta. */
const STRICT = { fetchPolicy: 'no-cache', errorPolicy: 'none' } as const

export type WalletStart = { kind: 'STARTED' } | { kind: 'REJECTED' | 'UNKNOWN'; message: string }

const serverError = (error: unknown): { message?: string; extensions?: { code?: unknown } } | undefined => (error as ApolloError | null)?.graphQLErrors?.[0]
export const walletErrorCode = (error: unknown): string => String(serverError(error)?.extensions?.code ?? '')
/**
 * El servidor rechazó la operación y no quedó nada guardado. Un fallo interno no lo asegura.
 * @param error Error de la operación.
 * @returns Si se puede empezar de cero.
 */
export const walletRejected = (error: unknown): boolean => !['', 'WALLET_OPERATION_FAILED'].includes(walletErrorCode(error))
/**
 * Texto para mostrar: el del servidor, o uno que no afirma nada si no hubo respuesta.
 * @param error Error de la operación.
 * @returns Mensaje.
 */
export const walletErrorText = (error: unknown): string => serverError(error)?.message ?? 'El servidor no respondió. El cobro sigue guardado: consulta su estado antes de repetir.'

/**
 * Cobro con QR de una venta: lo inicia, sigue su estado y avisa una sola vez cuando termina.
 * @param options Opciones.
 * @param options.skip Sin caja controlada no hay cobro verificado.
 * @param options.reference Venta con un cobro por resolver (p. ej. tras recargar); vacío si no hay.
 * @param options.onFinished Se llama una vez por cobro, solo cuando el servidor dice que terminó.
 * @returns Estado y acciones del cobro.
 */
export function useWalletCheckout ({ skip, reference, onFinished }: { skip: boolean; reference: string; onFinished: (checkout: WalletCheckout) => void }) {
  // El frontend publicado puede incluir la interfaz QR antes de que el backend tenga ese módulo.
  // Sin habilitación explícita no se consulta ni se ejecuta ninguna operación de cobro QR.
  const disabled = skip || process.env.NEXT_PUBLIC_WALLET_PAYMENTS_ENABLED !== 'true'
  const client = useApolloClient()
  const { data, error: setupError, refetch } = useQuery<{ walletPaymentSetup: WalletPaymentSetup }>(WALLET_PAYMENT_SETUP, { skip: disabled, fetchPolicy: 'cache-and-network' })
  /** El QR lo pudo reemplazar o pausar otra persona. Si no se puede leer, queda lo último conocido. */
  const reloadSetup = useCallback(async (): Promise<void> => { await refetch().catch(() => undefined) }, [refetch])
  const [checkout, setCheckout] = useState<WalletCheckout | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const finished = useRef('')
  const changes = useRef(0)
  const notify = useRef(onFinished)
  const wanted = useRef(reference)

  notify.current = onFinished
  wanted.current = reference
  const current = !disabled && checkout !== null && checkout.saleReference === reference ? checkout : null
  const currentId = current?.id
  const status = current?.status
  const receivedMinor = current?.receivedMinor

  useEffect(() => {
    if (disabled) return undefined
    const reload = (): void => { void reloadSetup() }
    // Sin configuración la caja no sabría que ese medio se cobra con QR: se insiste.
    const retry = setupError ? setInterval(reload, SETUP_RETRY_MS) : undefined

    window.addEventListener('focus', reload)

    return () => { window.removeEventListener('focus', reload); clearInterval(retry) }
  }, [disabled, setupError, reloadSetup])

  // Lo que se avisó era sobre un estado anterior.
  useEffect(() => { setError('') }, [status, receivedMinor])

  const lookup = useCallback(async (saleReference: string): Promise<WalletCheckout | null> => {
    if (disabled) throw new Error('Los cobros QR están desactivados en esta versión.')
    try {
      const result = await client.query<{ walletCheckout: WalletCheckout | null }>({ query: WALLET_CHECKOUT, variables: { saleReference }, ...STRICT })

      return result.data?.walletCheckout ?? null
    } catch (failure) {
      if (walletErrorCode(failure) === 'WALLET_DISABLED') return null
      throw failure
    }
  }, [client, disabled])

  /** Encuentra el cobro que quedó abierto. Lanza si no se pudo saber: no saber no es «no hay». */
  const recover = useCallback(async (saleReference: string): Promise<boolean> => {
    const found = await lookup(saleReference)

    if (found) setCheckout(found)

    return found !== null
  }, [lookup])

  const mutate = useCallback(async (mutation: DocumentNode, variables: Record<string, unknown>): Promise<WalletCheckout> => {
    if (disabled) throw new Error('Los cobros QR están desactivados en esta versión.')
    const result = await client.mutate<Record<string, WalletCheckout>>({ mutation, variables, ...STRICT })
    const next = Object.values(result.data ?? {})[0]

    changes.current += 1

    if (!next?.id) throw new Error('Respuesta sin cobro')
    setCheckout(next)

    return next
  }, [client, disabled])

  const act = useCallback(async (mutation: DocumentNode, variables: Record<string, unknown>): Promise<boolean> => {
    setBusy(true)
    setError('')
    try { await mutate(mutation, variables); return true } catch (failure) { setError(walletErrorText(failure)); return false } finally { setBusy(false) }
  }, [mutate])

  const start = useCallback(async (sale: Record<string, unknown>, saleReference: string, amount?: string, mode: WalletMode = 'VERIFIED'): Promise<WalletStart> => {
    if (disabled) return { kind: 'REJECTED', message: 'Los cobros QR están desactivados en esta versión.' }
    setError('')
    try {
      // Antes de mostrar el QR fijo: el que se ve debe ser el vigente.
      if (mode === 'MANUAL') await reloadSetup()
      await mutate(START_WALLET_CHECKOUT, { sale, amount: amount || null, mode })

      return { kind: 'STARTED' }
    } catch (failure) {
      const message = walletErrorText(failure)

      // Sin respuesta del servidor pudo quedar un cobro creado; con ella, se comprueba antes de darlo por inexistente.
      if (!serverError(failure)) return { kind: 'UNKNOWN', message }
      try { return await recover(saleReference) ? { kind: 'STARTED' } : { kind: 'REJECTED', message } } catch { return { kind: 'UNKNOWN', message } }
    }
  }, [disabled, mutate, recover, reloadSetup])

  /**
   * El identificador se conserva hasta que el servidor responde: repetir tras perder la conexión no acredita el ingreso dos veces.
   * Va atado a lo recibido: si aquel abono sí quedó, el siguiente es otro ingreso.
   */
  const confirmations = useRef(new Map<string, string>())
  const confirmManual = useCallback(async (payment: WalletManualPayment, cashSessionId: string): Promise<boolean> => {
    if (!currentId) return false
    const pending = confirmations.current
    const key = `${currentId}:${receivedMinor ?? ''}`
    const confirmationId = pending.get(key) ?? newConfirmationId()

    pending.set(key, confirmationId)
    setBusy(true)
    setError('')
    try {
      await mutate(CONFIRM_WALLET_MANUAL_PAYMENT, { id: currentId, input: { confirmationId, received: payment.received, reference: payment.reference || null, cashSessionId } })
      pending.delete(key)

      return true
    } catch (failure) {
      if (walletRejected(failure)) pending.delete(key)
      setError(walletErrorText(failure))

      return false
    } finally { setBusy(false) }
  }, [currentId, receivedMinor, mutate])

  useEffect(() => {
    if (disabled || !reference || currentId) return undefined
    let active = true
    let timer: ReturnType<typeof setTimeout>
    // Se insiste hasta encontrarlo: otra pestaña puede estar creándolo, o el servidor no respondió.
    const find = async (): Promise<void> => {
      const found = await recover(reference).catch(() => false)

      if (active && !found) timer = setTimeout(() => { void find() }, WALLET_POLL_MS)
    }

    void find()

    return () => { active = false; clearTimeout(timer) }
  }, [disabled, reference, currentId, recover])

  useEffect(() => {
    if (status !== 'OPEN' || !currentId) return undefined
    let active = true
    let timer: ReturnType<typeof setTimeout>
    const poll = async (): Promise<void> => {
      const seen = changes.current

      try {
        const result = await client.query<{ walletCheckout: WalletCheckout | null }>({ query: WALLET_CHECKOUT, variables: { id: currentId }, ...STRICT })

        // Una acción respondió mientras se leía: esta lectura es anterior.
        if (active && seen === changes.current && result.data?.walletCheckout) setCheckout(result.data.walletCheckout)
      } catch { /* sin conexión con el servidor local: el estado mostrado no cambia y se vuelve a intentar */ }
      if (active) timer = setTimeout(() => { void poll() }, WALLET_POLL_MS)
    }

    timer = setTimeout(() => { void poll() }, WALLET_POLL_MS)

    return () => { active = false; clearTimeout(timer) }
  }, [client, currentId, status])

  useEffect(() => {
    if (!current || current.status === 'OPEN' || finished.current === current.id || current.saleReference !== wanted.current) return
    finished.current = current.id
    notify.current(current)
  }, [current])

  return {
    setup: disabled ? null : data?.walletPaymentSetup ?? null, checkout: current, busy, error, start, recover, confirmManual,
    refresh: async (): Promise<boolean> => { if (!currentId) return false; const done = await act(REFRESH_WALLET_CHECKOUT, { id: currentId }); return done },
    nextQr: async (amount?: string): Promise<boolean> => { if (!currentId) return false; const done = await act(NEXT_WALLET_QR, { id: currentId, amount: amount || null }); return done },
    release: async (reason?: string): Promise<boolean> => { if (!currentId) return false; const done = await act(RELEASE_WALLET_CHECKOUT, { id: currentId, reason: reason || null }); return done },
    retrySettlement: async (cashSessionId: string): Promise<boolean> => { if (!currentId) return false; const done = await act(RETRY_WALLET_SETTLEMENT, { id: currentId, cashSessionId }); return done }
  }
}
