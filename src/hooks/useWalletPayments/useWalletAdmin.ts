import { type DocumentNode, useApolloClient, useQuery } from '@apollo/client'
import { useCallback, useRef, useState } from 'react'

import { newConfirmationId } from './confirmation-id'
import { CONFIRM_WALLET_MANUAL_PAYMENT, INSPECT_WALLET_QR, REFRESH_WALLET_CHECKOUT, RELEASE_WALLET_CHECKOUT, REQUEST_WALLET_REVERSAL, RESOLVE_WALLET_INCIDENT, RETIRE_WALLET_ACCOUNT, RETIRE_WALLET_MANUAL_ACCOUNT, RETRY_WALLET_SETTLEMENT, SAVE_WALLET_ACCOUNT, SAVE_WALLET_MANUAL_ACCOUNT, SAVE_WALLET_SETTINGS, SET_WALLET_MANUAL_ACTIVE, TEST_WALLET_ACCOUNT, WALLET_INCIDENTS, WALLET_PAYMENT_SETUP, WALLET_PENDING } from './queries'
import { walletErrorText, walletRejected } from './useWalletCheckout'

import type { WalletAccountInput, WalletCheckout, WalletIncident, WalletManualAccountInput, WalletManualPayment, WalletPaymentSetup, WalletQrReading, WalletSettings } from './types'

const LIVE = { fetchPolicy: 'network-only', nextFetchPolicy: 'network-only', errorPolicy: 'none' } as const
const REFRESH_MS = 10_000

export type WalletActionResult = { ok: true; data: unknown } | { ok: false; message: string; /** Rechazo definitivo: no quedó nada guardado. */ rejected?: boolean }

/**
 * Cuenta del comercio, cobros sin terminar e incidencias.
 * @param options Opciones.
 * @param options.canAudit Puede ver las incidencias.
 * @returns Datos y acciones; cada acción devuelve si se hizo y, si no, por qué.
 */
export function useWalletAdmin ({ canAudit }: { canAudit: boolean }) {
  const client = useApolloClient()
  const setup = useQuery<{ walletPaymentSetup: WalletPaymentSetup }>(WALLET_PAYMENT_SETUP, LIVE)
  const pending = useQuery<{ walletPendingCheckouts: WalletCheckout[] }>(WALLET_PENDING, { ...LIVE, variables: { limit: 50 }, pollInterval: REFRESH_MS })
  const incidents = useQuery<{ walletIncidents: WalletIncident[] }>(WALLET_INCIDENTS, { ...LIVE, variables: { limit: 50 }, skip: !canAudit, pollInterval: canAudit ? REFRESH_MS : 0 })
  const [running, setRunning] = useState('')

  /** Un identificador por cobro hasta tener respuesta: repetir sin ella no acredita dos veces. */
  const confirmations = useRef(new Map<string, string>())

  const run = useCallback(async (key: string, mutation: DocumentNode, variables: Record<string, unknown>): Promise<WalletActionResult> => {
    setRunning(key)
    try {
      const result = await client.mutate<Record<string, unknown>>({ mutation, variables, fetchPolicy: 'no-cache', errorPolicy: 'none' })

      return { ok: true, data: Object.values(result.data ?? {})[0] }
    } catch (failure) { return { ok: false, message: walletErrorText(failure), rejected: walletRejected(failure) } } finally {
      setRunning('')
      void client.refetchQueries({ include: canAudit ? [WALLET_PAYMENT_SETUP, WALLET_PENDING, WALLET_INCIDENTS] : [WALLET_PAYMENT_SETUP, WALLET_PENDING] }).catch(() => undefined)
    }
  }, [canAudit, client])

  return {
    setup: setup.data?.walletPaymentSetup ?? null, setupError: setup.error ? walletErrorText(setup.error) : '', loading: setup.loading && !setup.data,
    pending: pending.data?.walletPendingCheckouts ?? [], pendingError: pending.error ? walletErrorText(pending.error) : '',
    incidents: incidents.data?.walletIncidents ?? [], incidentsError: incidents.error ? walletErrorText(incidents.error) : '',
    running,
    inspect: async (value: string): Promise<WalletQrReading | null> => {
      try { return (await client.query<{ inspectWalletQr: WalletQrReading }>({ query: INSPECT_WALLET_QR, variables: { value }, fetchPolicy: 'no-cache', errorPolicy: 'none' })).data.inspectWalletQr } catch { return null }
    },
    saveManual: (input: WalletManualAccountInput) => run('manual-save', SAVE_WALLET_MANUAL_ACCOUNT, { input }),
    setManualActive: (active: boolean) => run('manual-active', SET_WALLET_MANUAL_ACTIVE, { active }),
    retireManual: () => run('manual-retire', RETIRE_WALLET_MANUAL_ACCOUNT, {}),
    saveSettings: (input: Partial<WalletSettings>) => run('settings', SAVE_WALLET_SETTINGS, { input }),
    confirmManual: async (id: string, payment: WalletManualPayment, cashSessionId: string): Promise<WalletActionResult> => {
      // Atado a lo recibido, como en la caja: si el abono anterior sí quedó, este es otro ingreso.
      const key = `${id}:${pending.data?.walletPendingCheckouts.find(checkout => checkout.id === id)?.receivedMinor ?? ''}`
      const confirmationId = confirmations.current.get(key) ?? newConfirmationId()

      confirmations.current.set(key, confirmationId)
      const result = await run(`confirm:${id}`, CONFIRM_WALLET_MANUAL_PAYMENT, { id, input: { confirmationId, received: payment.received, reference: payment.reference || null, cashSessionId } })

      if (result.ok || result.rejected) confirmations.current.delete(key)

      return result
    },
    save: (input: WalletAccountInput) => run('save', SAVE_WALLET_ACCOUNT, { input }),
    retire: () => run('retire', RETIRE_WALLET_ACCOUNT, {}),
    test: () => run('test', TEST_WALLET_ACCOUNT, {}),
    refresh: (id: string) => run(`refresh:${id}`, REFRESH_WALLET_CHECKOUT, { id }),
    release: (id: string, reason: string) => run(`release:${id}`, RELEASE_WALLET_CHECKOUT, { id, reason: reason || null }),
    retrySettlement: (id: string, cashSessionId: string) => run(`settle:${id}`, RETRY_WALLET_SETTLEMENT, { id, cashSessionId }),
    reverse: (attemptId: string, phone: string) => run(`reverse:${attemptId}`, REQUEST_WALLET_REVERSAL, { attemptId, phone }),
    resolve: (id: string, resolution: string) => run(`resolve:${id}`, RESOLVE_WALLET_INCIDENT, { id, resolution })
  }
}
