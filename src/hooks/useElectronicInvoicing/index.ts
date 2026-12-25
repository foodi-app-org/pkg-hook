import { type DocumentNode, type QueryHookOptions, useApolloClient, useQuery } from '@apollo/client'
import { useCallback, useEffect, useRef, useState } from 'react'

import { FISCAL_ATTENTION_POLL_MS, FISCAL_PAGE_SIZE, FISCAL_POLL_MS, isFiscalDocumentInFlight, isFiscalModuleMissing, isFiscalSaleInFlight, toFiscalPartyInput } from './helpers'
import * as Q from './queries'

import type {
  FiscalAttention, FiscalDocument, FiscalDocumentDetail, FiscalDocumentStatus, FiscalDocumentType, FiscalGrant, FiscalIntent, FiscalIntentStatus, FiscalPackage, FiscalParty, FiscalPeriodTotal, FiscalRange,
  FiscalRangeInput, FiscalReadiness, FiscalRepresentation, FiscalResult, FiscalSaleState, FiscalSettings, FiscalSettingsInput, ReceivedFiscalDocument
} from './types'

export * from './helpers'
export * from './queries'
export * from './types'

const EMPTY_LIST: never[] = []
// Las operaciones puntuales piden `errorPolicy: 'none'`: con la política 'all' de la aplicación el motivo del servidor no llegaría al `catch`.
const OFFLINE: FiscalResult = { success: false, message: 'No se pudo completar. Revisa la conexión e inténtalo de nuevo.', code: 'NETWORK' }
/** Un corte no dice si el servidor alcanzó a ejecutar la acción: no se invita a repetirla. */
const UNKNOWN: FiscalResult = { success: false, message: 'No se sabe si se completó. Revisa el estado antes de repetir.', code: 'NETWORK' }
/** Consultas que cambian con cualquier acción fiscal; solo se repiten las que están en pantalla. */
const AFFECTED: DocumentNode[] = [Q.GET_FISCAL_ENABLED, Q.GET_FISCAL_SETUP, Q.GET_FISCAL_DOCUMENTS, Q.GET_FISCAL_INTENTS, Q.GET_FISCAL_STATUS_COUNTS, Q.GET_FISCAL_ATTENTION, Q.GET_FISCAL_DOCUMENT, Q.GET_FISCAL_SALE_STATE, Q.GET_FISCAL_CUSTOMER]
const isHidden = (): boolean => typeof document !== 'undefined' && document.visibilityState === 'hidden'

/**
 * Ejecuta una mutación fiscal y vuelve a leer lo que está en pantalla. Una a la vez por componente: un segundo
 * clic mientras la primera está en curso no llega al servidor.
 * @returns función que ejecuta la mutación y si hay una en curso.
 */
const useFiscalMutation = () => {
  const client = useApolloClient()
  const active = useRef(new Set<string>())
  const [busy, setBusy] = useState(false)

  const run = useCallback(async (mutation: DocumentNode, name: string, variables: Record<string, unknown>): Promise<FiscalResult> => {
    const running = active.current
    if (running.size > 0) return { success: false, message: 'Hay otra operación en curso.', code: 'BUSY' }
    running.add(name)
    setBusy(true)
    const reread = (): Promise<unknown> => client.refetchQueries({ include: 'active', onQueryUpdated: observable => AFFECTED.includes(observable.options.query) }).catch(() => undefined)
    try {
      const { data } = await client.mutate<Record<string, FiscalResult>>({ mutation, variables, fetchPolicy: 'no-cache', errorPolicy: 'none' })
      const result = data?.[name]
      // Aun rechazada se relee: el motivo suele ser que otra sesión cambió el estado.
      await reread()
      if (!result) return UNKNOWN
      return { success: result.success, message: result.message, code: result.code ?? null }
    } catch (error) {
      const denied = (error as { graphQLErrors?: Array<{ message: string }> }).graphQLErrors?.[0]?.message
      if (denied) return { success: false, message: denied, code: 'DENIED' }
      await reread()
      return UNKNOWN
    } finally {
      running.delete(name)
      setBusy(false)
    }
  }, [client])

  return { run, busy }
}

/**
 * Configuración, lista de requisitos y rangos de numeración. Llegan juntos porque los requisitos dependen de los otros dos.
 * @param options opciones de la consulta.
 * @param options.skip omite la consulta.
 * @returns datos y acciones de configuración.
 */
export const useFiscalSetup = ({ skip = false }: { skip?: boolean } = {}) => {
  const client = useApolloClient()
  const { data, loading, error, refetch } = useQuery<{ fiscalSettings: FiscalSettings, fiscalReadiness: FiscalReadiness, fiscalRanges: FiscalRange[] }>(
    Q.GET_FISCAL_SETUP, { skip, fetchPolicy: 'cache-and-network' })
  const { run, busy } = useFiscalMutation()

  return {
    settings: data?.fiscalSettings ?? null,
    readiness: data?.fiscalReadiness ?? null,
    ranges: data?.fiscalRanges ?? (EMPTY_LIST as FiscalRange[]),
    loading,
    error,
    refetch,
    saving: busy,
    updateSettings: useCallback((input: FiscalSettingsInput) => run(Q.UPDATE_FISCAL_SETTINGS, 'updateFiscalSettings', {
      input: input.issuer ? { ...input, issuer: toFiscalPartyInput(input.issuer) } : input
    }), [run]),
    setEnabled: useCallback((enabled: boolean) => run(Q.SET_FISCAL_ENABLED, 'setFiscalEnabled', { enabled }), [run]),
    createRange: useCallback((input: FiscalRangeInput) => run(Q.CREATE_FISCAL_RANGE, 'createFiscalRange', { input }), [run]),
    closeRange: useCallback((id: string) => run(Q.CLOSE_FISCAL_RANGE, 'closeFiscalRange', { id }), [run]),
    reconcileRange: useCallback((id: string, nextNumber: string) => run(Q.RECONCILE_FISCAL_RANGE, 'reconcileFiscalRange', { id, nextNumber }), [run]),
    /** Permiso de un solo uso para cargar una credencial. No se guarda en caché. */
    authorizeCredential: useCallback(async (): Promise<FiscalGrant> => {
      try {
        const { data } = await client.mutate<{ authorizeFiscalCredential: Omit<FiscalGrant, 'code'> }>({ mutation: Q.AUTHORIZE_FISCAL_CREDENTIAL, fetchPolicy: 'no-cache', errorPolicy: 'none' })
        return data ? { ...data.authorizeFiscalCredential, code: null } : { ...OFFLINE, grant: null }
      } catch (error) {
        const denied = (error as { graphQLErrors?: Array<{ message: string }> }).graphQLErrors?.[0]?.message
        return { ...OFFLINE, ...(denied ? { message: denied, code: 'DENIED' } : {}), grant: null }
      }
    }, [client])
  }
}

/**
 * Datos con los que se factura a un cliente identificado.
 * @param clientId cliente; null omite la consulta.
 * @returns datos fiscales (null si no tiene) y su guardado.
 */
export const useFiscalCustomer = (clientId: string | null) => {
  const { data, loading, error, refetch } = useQuery<{ fiscalCustomer: FiscalParty | null }>(Q.GET_FISCAL_CUSTOMER, {
    variables: { clientId }, skip: !clientId, fetchPolicy: 'network-only'
  })
  const { run, busy } = useFiscalMutation()

  return {
    party: data?.fiscalCustomer ?? null,
    loading,
    error,
    refetch,
    saving: busy,
    save: useCallback((party: FiscalParty) => run(Q.SET_FISCAL_CUSTOMER, 'setFiscalCustomer', { clientId, party: toFiscalPartyInput(party) }), [clientId, run])
  }
}

/**
 * Si el comercio expide documentos electrónicos. Falso mientras no se sepa o el servidor no tenga el módulo.
 * @param options opciones de la consulta.
 * @param options.skip omite la consulta.
 * @returns true con la facturación electrónica activa.
 */
export const useFiscalEnabled = ({ skip = false }: { skip?: boolean } = {}): boolean =>
  useQuery<{ fiscalEnabled: boolean }>(Q.GET_FISCAL_ENABLED, { skip, fetchPolicy: 'cache-and-network' }).data?.fiscalEnabled ?? false

/**
 * Página por cursor. Cambiar el filtro vuelve a la primera; «anterior» reutiliza los cursores ya vistos.
 * @param query consulta de la lista.
 * @param name campo de la respuesta.
 * @param filter filtros de la consulta.
 * @param options opciones de la consulta.
 * @returns filas de la página y navegación.
 */
const useCursorList = <T extends { cursor: string }>(query: DocumentNode, name: string, filter: Record<string, unknown>, options: QueryHookOptions) => {
  const key = JSON.stringify(filter)
  const [page, setPage] = useState<{ key: string, cursors: string[] }>({ key, cursors: [] })
  const cursors = page.key === key ? page.cursors : (EMPTY_LIST as string[])
  const after = cursors[cursors.length - 1] ?? null
  // Se pide una fila de más: indica si hay otra página sin mostrarla.
  const { data, previousData, loading, error, refetch } = useQuery<Record<string, T[]>>(query, {
    ...options, variables: { ...filter, after, limit: FISCAL_PAGE_SIZE + 1 }, fetchPolicy: 'cache-and-network'
  })
  const rows = data?.[name]
  const items = rows?.slice(0, FISCAL_PAGE_SIZE) ?? (EMPTY_LIST as T[])
  const last = items[items.length - 1]?.cursor

  return {
    items,
    /** Primera carga de esta página: no hay filas que mostrar todavía. */
    loading: loading && !rows,
    refreshing: loading && Boolean(rows ?? previousData),
    error,
    refetch,
    page: cursors.length + 1,
    hasPrevious: cursors.length > 0,
    hasNext: (rows?.length ?? 0) > FISCAL_PAGE_SIZE,
    next: () => { if (last && (rows?.length ?? 0) > FISCAL_PAGE_SIZE) setPage({ key, cursors: [...cursors, last] }) },
    previous: () => { setPage({ key, cursors: cursors.slice(0, -1) }) }
  }
}

/**
 * Documentos expedidos, del más reciente al más antiguo.
 * @param filter filtros y opciones.
 * @param filter.status estado ante la DIAN.
 * @param filter.docType tipo de documento.
 * @param filter.skip omite la consulta.
 * @returns página de documentos y navegación.
 */
export const useFiscalDocuments = ({ status = null, docType = null, skip = false }: { status?: FiscalDocumentStatus | null, docType?: FiscalDocumentType | null, skip?: boolean } = {}) => {
  const list = useCursorList<FiscalDocument>(Q.GET_FISCAL_DOCUMENTS, 'fiscalDocuments', { status, docType }, { skip })
  usePolling(list.items.some(isFiscalDocumentInFlight), list.refetch)
  return list
}

/**
 * Ventas y devoluciones por estado de su obligación: BLOCKED es lo que alguien debe corregir.
 * @param filter filtros y opciones.
 * @param filter.status estado de la obligación.
 * @param filter.skip omite la consulta.
 * @returns página de obligaciones y navegación.
 */
export const useFiscalIntents = ({ status, skip = false }: { status: FiscalIntentStatus, skip?: boolean }) =>
  useCursorList<FiscalIntent>(Q.GET_FISCAL_INTENTS, 'fiscalIntents', { status }, { skip })

/**
 * Repite una lectura mientras algo siga en curso y la pestaña esté visible.
 * @param active hay algo en curso.
 * @param refetch lectura a repetir.
 * @param every milisegundos entre lecturas.
 */
const usePolling = (active: boolean, refetch: () => Promise<unknown>, every = FISCAL_POLL_MS): void => {
  useEffect(() => {
    if (!active) return undefined
    const timer = setInterval(() => { if (!isHidden()) refetch().catch(() => undefined) }, every)
    return () => { clearInterval(timer) }
  }, [active, every, refetch])
}

/**
 * Totales por estado, con las claves `DOCUMENT_<estado>` e `INTENT_<estado>`.
 * @param options opciones de la consulta.
 * @param options.skip omite la consulta.
 * @returns totales por estado.
 */
export const useFiscalStatusCounts = ({ skip = false }: { skip?: boolean } = {}) => {
  const { data, loading, error, refetch } = useQuery<{ fiscalStatusCounts: Array<{ status: string, total: number }> }>(Q.GET_FISCAL_STATUS_COUNTS, { skip, fetchPolicy: 'cache-and-network' })
  const totalOf = useCallback((status: string): number => data?.fiscalStatusCounts.find(row => row.status === status)?.total ?? 0, [data])
  return { counts: data?.fiscalStatusCounts ?? null, totalOf, loading, error, refetch }
}

/**
 * Lo que requiere atención, para los avisos globales.
 * @param options opciones de la consulta.
 * @param options.skip omite la consulta: el rol no puede verla.
 * @returns totales y alertas; null sin permiso, sin respuesta o con un servidor sin el módulo.
 */
export const useFiscalAttention = ({ skip = false }: { skip?: boolean } = {}): FiscalAttention | null => {
  const { data, error, refetch } = useQuery<{ fiscalAttention: FiscalAttention | null }>(Q.GET_FISCAL_ATTENTION, { skip, fetchPolicy: 'cache-and-network' })
  usePolling(!skip && !isFiscalModuleMissing(error), refetch, FISCAL_ATTENTION_POLL_MS)
  return skip ? null : data?.fiscalAttention ?? null
}

/**
 * Documento con su bitácora de envíos y su representación gráfica.
 * @param id documento; null omite la consulta.
 * @returns documento, representación y descargas.
 */
export const useFiscalDocument = (id: string | null) => {
  const client = useApolloClient()
  const { data, loading, error, refetch } = useQuery<{ fiscalDocument: FiscalDocumentDetail | null, fiscalRepresentation: FiscalRepresentation | null }>(
    Q.GET_FISCAL_DOCUMENT, { variables: { id }, skip: !id, fetchPolicy: 'cache-and-network' })
  const document = data?.fiscalDocument ?? null
  usePolling(Boolean(document && isFiscalDocumentInFlight(document)), refetch)

  return {
    document,
    representation: data?.fiscalRepresentation ?? null,
    loading,
    error,
    refetch,
    /** No se guarda en caché: contiene datos del cliente. */
    loadXml: useCallback(async (): Promise<string | null> => {
      if (!id) return null
      const reply = await client.query<{ fiscalDocumentXml: string | null }>({ query: Q.GET_FISCAL_DOCUMENT_XML, variables: { id }, fetchPolicy: 'no-cache', errorPolicy: 'none' })
      return reply.data?.fiscalDocumentXml ?? null
    }, [client, id]),
    /** Archivo para el cliente. Lanza con el motivo del servidor si aún no se puede entregar. */
    loadPackage: useCallback(async (): Promise<FiscalPackage | null> => {
      if (!id) return null
      const reply = await client.query<{ fiscalDocumentPackage: FiscalPackage }>({ query: Q.GET_FISCAL_DOCUMENT_PACKAGE, variables: { id }, fetchPolicy: 'no-cache', errorPolicy: 'none' })
      return reply.data?.fiscalDocumentPackage ?? null
    }, [client, id])
  }
}

/**
 * Estado fiscal de una venta y de sus devoluciones, independiente del estado del pedido y del pago.
 * @param reference código de la venta.
 * @param options opciones de la consulta.
 * @param options.skip omite la consulta.
 * @returns estado fiscal de la venta.
 */
export const useFiscalSaleState = (reference: string, { skip = false }: { skip?: boolean } = {}) => {
  const { data, loading, error, refetch } = useQuery<{ fiscalSaleState: FiscalSaleState }>(Q.GET_FISCAL_SALE_STATE, {
    variables: { reference }, skip: skip || !reference, fetchPolicy: 'cache-and-network'
  })
  const state = data?.fiscalSaleState ?? null
  usePolling(isFiscalSaleInFlight(state), refetch)
  return { state, loading, error, refetch }
}

/**
 * Reintentar una venta bloqueada, expedir otro documento en lugar de uno rechazado y enviarlo al cliente.
 * @returns acciones sobre obligaciones y documentos.
 */
export const useFiscalActions = () => {
  const { run, busy } = useFiscalMutation()
  return {
    busy,
    retryIntent: useCallback((id: string) => run(Q.RETRY_FISCAL_INTENT, 'retryFiscalIntent', { id }), [run]),
    reissueDocument: useCallback((id: string) => run(Q.REISSUE_FISCAL_DOCUMENT, 'reissueFiscalDocument', { id }), [run]),
    /** Sin correo va al registrado del cliente: es el único destino sin permiso para consultar sus datos. */
    sendDocument: useCallback((id: string, email?: string) => run(Q.SEND_FISCAL_DOCUMENT, 'sendFiscalDocument', email ? { id, email } : { id }), [run])
  }
}

/**
 * Totales expedidos en un período de días civiles de Colombia, ambos incluidos.
 * @param period período y opciones.
 * @param period.from primer día, AAAA-MM-DD.
 * @param period.to último día, AAAA-MM-DD.
 * @param period.skip omite la consulta.
 * @returns totales por tipo, ambiente y estado.
 */
export const useFiscalPeriodSummary = ({ from, to, skip = false }: { from: string, to: string, skip?: boolean }) => {
  const { data, loading, error, refetch } = useQuery<{ fiscalPeriodSummary: FiscalPeriodTotal[] }>(Q.GET_FISCAL_PERIOD_SUMMARY, {
    variables: { from, to }, skip: skip || !from || !to, fetchPolicy: 'cache-and-network'
  })
  return { totals: data?.fiscalPeriodSummary ?? null, loading, error, refetch }
}

/**
 * Interpreta el XML de una factura de proveedor. No guarda, contabiliza ni verifica nada ante la DIAN.
 * @returns lectura, documento interpretado y error.
 */
export const useReceivedFiscalDocument = () => {
  const client = useApolloClient()
  const latest = useRef(0)
  const [state, setState] = useState<{ document: ReceivedFiscalDocument | null, error: string | null, loading: boolean }>({ document: null, error: null, loading: false })

  const read = useCallback(async (xml: string): Promise<ReceivedFiscalDocument | null> => {
    const turn = ++latest.current
    setState({ document: null, error: null, loading: true })
    let next: { document: ReceivedFiscalDocument | null, error: string | null }
    try {
      const reply = await client.query<{ readReceivedFiscalDocument: ReceivedFiscalDocument }>({ query: Q.READ_RECEIVED_FISCAL_DOCUMENT, variables: { xml }, fetchPolicy: 'no-cache', errorPolicy: 'none' })
      next = { document: reply.data.readReceivedFiscalDocument, error: null }
    } catch (error) {
      next = { document: null, error: (error as { graphQLErrors?: Array<{ message: string }> }).graphQLErrors?.[0]?.message ?? OFFLINE.message }
    }
    // Se eligió otro archivo mientras tanto: gana el último.
    if (turn !== latest.current) return null
    setState({ ...next, loading: false })
    return next.document
  }, [client])
  const clear = useCallback(() => { latest.current++; setState({ document: null, error: null, loading: false }) }, [])

  return { ...state, read, clear }
}
