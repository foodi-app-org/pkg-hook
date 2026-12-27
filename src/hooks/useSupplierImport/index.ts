import { type DocumentNode, useApolloClient, useMutation, useQuery, useSubscription } from '@apollo/client'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { type ProductImportFile, saveProductImportFile } from '../useProductImport'

import {
  APPEND_SUPPLIER_IMPORT_ROWS,
  BULK_UPDATE_SUPPLIER_IMPORT_ROWS,
  CANCEL_SUPPLIER_IMPORT,
  CONFIRM_SUPPLIER_IMPORT,
  CREATE_SUPPLIER_IMPORT,
  DISCARD_SUPPLIER_IMPORT,
  GET_SUPPLIER_IMPORT,
  GET_SUPPLIER_IMPORT_FAILED_ROWS,
  GET_SUPPLIER_IMPORT_REPORT_FILE,
  GET_SUPPLIER_IMPORT_ROWS,
  GET_SUPPLIER_IMPORT_TEMPLATE,
  GET_SUPPLIER_IMPORTS,
  RETRY_SUPPLIER_IMPORT,
  SUPPLIER_IMPORT_PROGRESS,
  UPDATE_SUPPLIER_IMPORT_ROWS,
  VALIDATE_SUPPLIER_IMPORT
} from './queries'
import {
  SUPPLIER_IMPORT_BATCH_SIZE,
  SUPPLIER_IMPORT_DRAFT_STATUSES,
  SUPPLIER_IMPORT_FINAL_STATUSES,
  type SupplierImportJob,
  type SupplierImportPayload,
  type SupplierImportProgress,
  type SupplierImportRow,
  type SupplierImportRowChange,
  type SupplierImportRowFilter,
  type SupplierImportRowInput,
  type SupplierImportRowPatch,
  type SupplierImportTemplateFormat
} from './types'

export * from './file'
export * from './types'

/** Referencia estable: `?? []` crearía un arreglo nuevo por render y dispararía efectos en bucle. */
const EMPTY_LIST: never[] = []
const CONNECTION_ERROR = 'No se pudo conectar con el servidor. Revisa tu conexión e inténtalo de nuevo.'
const POLL_MS = 3000
const SILENCE_MS = 4 * POLL_MS
const ROW_QUERIES = ['supplierImportRows']
const JOB_QUERIES = ['supplierImport', 'supplierImports']
/** El directorio cambió: listado de proveedores y selectores de proveedor. */
const DIRECTORY_FIELD = 'thirdParties'

const errorText = (error: unknown): string => error instanceof Error && error.message ? error.message : CONNECTION_ERROR
const failure = (message: string): SupplierImportPayload => ({ success: false, message, code: 'CLIENT_ERROR', job: null })

/**
 * Descarga de la plantilla, las filas fallidas y el reporte.
 * @returns Descargas y cuál está en curso.
 */
export const useSupplierImportFiles = () => {
  const client = useApolloClient()
  const [downloading, setDownloading] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const run = useCallback(async (query: DocumentNode, field: string, variables: Record<string, string>, fallbackName: string, token: string): Promise<boolean> => {
    setDownloading(token)
    setError(null)
    try {
      const { data } = await client.query<Record<string, ProductImportFile | undefined>>({ query, variables, fetchPolicy: 'no-cache' })
      const file = data?.[field]
      if (file?.success && saveProductImportFile(file, fallbackName)) {return true}
      setError(file?.message ?? 'No se pudo generar el archivo.')
      return false
    } catch (cause) {
      setError(errorText(cause))
      return false
    } finally {
      setDownloading(null)
    }
  }, [client])

  return {
    downloading,
    error,
    downloadTemplate: (format: SupplierImportTemplateFormat) => run(GET_SUPPLIER_IMPORT_TEMPLATE, 'supplierImportTemplate', { format }, `plantilla-proveedores.${format.toLowerCase()}`, format),
    downloadFailedRows: (jobId: string) => run(GET_SUPPLIER_IMPORT_FAILED_ROWS, 'supplierImportFailedRows', { jobId }, 'proveedores-con-error.csv', 'failedRows'),
    downloadReport: (jobId: string) => run(GET_SUPPLIER_IMPORT_REPORT_FILE, 'supplierImportReportFile', { jobId }, 'reporte-proveedores.csv', 'report')
  }
}

/**
 * Trabajo de importación con su resumen.
 * @param jobId Trabajo consultado; sin él no consulta.
 * @returns Trabajo, y `missing` cuando el servidor respondió que no existe.
 */
export const useSupplierImport = (jobId?: string | null) => {
  const { data, loading, error, refetch } = useQuery(GET_SUPPLIER_IMPORT, { variables: { id: jobId }, skip: !jobId, fetchPolicy: 'cache-and-network' })
  const payload = data?.supplierImport as SupplierImportPayload | undefined
  return {
    job: payload?.job ?? null,
    missing: payload?.code === 'SUPPLIER_IMPORT_NOT_FOUND',
    errorMessage: error?.message ?? (payload?.success === false ? String(payload.message ?? '') : null),
    loading,
    refetch
  }
}

export const useSupplierImports = ({ limit = 20, offset = 0 }: { limit?: number, offset?: number } = {}) => {
  const { data, loading, error } = useQuery(GET_SUPPLIER_IMPORTS, { variables: { limit, offset }, fetchPolicy: 'cache-and-network' })
  const page = data?.supplierImports
  return {
    items: (page?.items ?? EMPTY_LIST) as SupplierImportJob[],
    total: Number(page?.total ?? 0),
    errorMessage: error?.message ?? (page?.success === false ? String(page.message ?? '') : null),
    loading
  }
}

/**
 * Filas filtradas y paginadas en el servidor. Mientras llega otra página se conservan las anteriores.
 * @param jobId Trabajo; sin él no consulta.
 * @param filter Filtro del usuario.
 * @param page Página pedida.
 * @param page.limit Filas por página.
 * @param page.offset Desplazamiento.
 * @returns Filas, total del filtro y estado de la consulta.
 */
export const useSupplierImportRows = (jobId: string | null | undefined, filter: SupplierImportRowFilter, page: { limit?: number, offset?: number } = {}) => {
  // Sin valores vacíos: la variable es estable y el servidor no recibe cadenas en blanco.
  const clean = useMemo(() => Object.fromEntries(Object.entries(filter).flatMap(([key, value]) => {
    const next = typeof value === 'string' ? value.trim() : value
    return next ? [[key, next]] : []
  })), [filter])
  const { data, previousData, loading, error, refetch } = useQuery(GET_SUPPLIER_IMPORT_ROWS, {
    variables: { jobId, filter: clean, limit: page.limit ?? 50, offset: page.offset ?? 0 }, skip: !jobId, fetchPolicy: 'cache-and-network', notifyOnNetworkStatusChange: true
  })
  const result = (data ?? previousData)?.supplierImportRows
  return {
    items: (result?.items ?? EMPTY_LIST) as SupplierImportRow[],
    total: Number(result?.total ?? 0),
    errorMessage: error?.message ?? (result?.success === false ? String(result.message ?? '') : null),
    loading,
    refetch
  }
}

/**
 * Cambios del borrador y acciones sobre el trabajo. Nunca rechazan: un fallo de red vuelve como `success: false` con mensaje.
 * @returns Mutaciones y `saving`.
 */
export const useSupplierImportMutations = () => {
  const refetchRows = { refetchQueries: ROW_QUERIES }
  const refetchJobs = { refetchQueries: [...JOB_QUERIES, ...ROW_QUERIES] }
  const [updateRows, updateState] = useMutation(UPDATE_SUPPLIER_IMPORT_ROWS, refetchRows)
  const [bulkUpdate, bulkState] = useMutation(BULK_UPDATE_SUPPLIER_IMPORT_ROWS, refetchRows)
  const [confirm, confirmState] = useMutation(CONFIRM_SUPPLIER_IMPORT, refetchJobs)
  const [cancel, cancelState] = useMutation(CANCEL_SUPPLIER_IMPORT, refetchJobs)
  const [retry, retryState] = useMutation(RETRY_SUPPLIER_IMPORT, refetchJobs)
  const [discard, discardState] = useMutation(DISCARD_SUPPLIER_IMPORT, { refetchQueries: ['supplierImports'] })

  const call = async (run: () => Promise<{ data?: Record<string, SupplierImportPayload | undefined> | null }>, field: string): Promise<SupplierImportPayload> => {
    try {
      return (await run()).data?.[field] ?? failure(CONNECTION_ERROR)
    } catch (cause) {
      return failure(errorText(cause))
    }
  }

  return {
    updateRows: (jobId: string, patches: SupplierImportRowPatch[]) => call(() => updateRows({ variables: { jobId, patches } }), 'updateSupplierImportRows'),
    bulkUpdate: (jobId: string, filter: SupplierImportRowFilter, change: SupplierImportRowChange) => call(() => bulkUpdate({ variables: { jobId, filter, change } }), 'bulkUpdateSupplierImportRows'),
    confirm: (jobId: string, onlyValid = false) => call(() => confirm({ variables: { jobId, onlyValid } }), 'confirmSupplierImport'),
    cancel: (jobId: string) => call(() => cancel({ variables: { jobId } }), 'cancelSupplierImport'),
    retry: (jobId: string) => call(() => retry({ variables: { jobId } }), 'retrySupplierImport'),
    discard: (jobId: string) => call(() => discard({ variables: { jobId } }), 'discardSupplierImport'),
    saving: [updateState, bulkState, confirmState, cancelState, retryState, discardState].some(state => state.loading)
  }
}

export type SupplierImportDraftPhase = 'idle' | 'creating' | 'uploading' | 'validating' | 'cancelled' | 'error'
export interface SupplierImportDraftInput {
  /** Clave estable del archivo (`supplierImportKey`). */
  idempotencyKey: string
  fileName: string
  rows: SupplierImportRowInput[]
  /** Borrador anterior que este reemplaza; se descarta cuando el nuevo ya existe. */
  replaceJobId?: string | null
}

const NO_PROGRESS = { sent: 0, total: 0, percent: 0 }

/**
 * Crea el borrador, sube el archivo por lotes y lo valida.
 * @returns `start`, `cancel`, `reset` y el estado de la subida.
 */
export const useSupplierImportDraft = () => {
  const [create] = useMutation(CREATE_SUPPLIER_IMPORT)
  const [append] = useMutation(APPEND_SUPPLIER_IMPORT_ROWS)
  const [validate] = useMutation(VALIDATE_SUPPLIER_IMPORT, { refetchQueries: [...ROW_QUERIES, ...JOB_QUERIES] })
  const [discard] = useMutation(DISCARD_SUPPLIER_IMPORT)
  const [phase, setPhase] = useState<SupplierImportDraftPhase>('idle')
  const [progress, setProgress] = useState(NO_PROGRESS)
  const [error, setError] = useState<string | null>(null)
  /** Cada ejecución tiene su número: cancelar o reiniciar invalida la que esté en curso. */
  const run = useRef(0)
  useEffect(() => () => { run.current += 1 }, [])

  const start = useCallback(async ({ idempotencyKey, fileName, rows, replaceJobId = null }: SupplierImportDraftInput): Promise<SupplierImportJob | null> => {
    const current = run.current + 1
    run.current = current
    const active = () => run.current === current
    const fail = (message: string | null | undefined): null => {
      if (active()) { setError(message || CONNECTION_ERROR); setPhase('error') }
      return null
    }
    setError(null)
    setProgress({ sent: 0, total: rows.length, percent: 0 })
    setPhase('creating')
    try {
      const open = async (key: string) => (await create({ variables: { idempotencyKey: key, fileName } })).data?.createSupplierImport as SupplierImportPayload | undefined
      let created = await open(idempotencyKey)
      // La misma clave devuelve el mismo trabajo: si ya se confirmó o se canceló, este archivo empieza un borrador nuevo.
      if (created?.job && !SUPPLIER_IMPORT_DRAFT_STATUSES.includes(created.job.status)) {created = await open(`${idempotencyKey}-${Date.now().toString(36)}`)}
      if (!created?.success || !created.job) {return fail(created?.message)}
      const jobId = created.job.id
      if (!active()) {return null}

      setPhase('uploading')
      for (let offset = 0; offset < rows.length; offset += SUPPLIER_IMPORT_BATCH_SIZE) {
        const batch = rows.slice(offset, offset + SUPPLIER_IMPORT_BATCH_SIZE)
        // Repetir un rowNumber lo reemplaza: reintentar un lote tras un corte de red no duplica filas.
        const send = async () => (await append({ variables: { jobId, rows: batch } })).data?.appendSupplierImportRows as SupplierImportPayload | undefined
        const appended = await send().catch(() => active() ? send() : undefined)
        if (!active()) {return null}
        if (!appended?.success) {return fail(appended?.message)}
        const sent = offset + batch.length
        setProgress({ sent, total: rows.length, percent: Math.round((sent / rows.length) * 100) })
      }

      setPhase('validating')
      const validated = (await validate({ variables: { jobId } })).data?.validateSupplierImport as SupplierImportPayload | undefined
      if (!active()) {return null}
      if (!validated?.success || !validated.job) {return fail(validated?.message)}
      setPhase('idle')
      // Solo con el reemplazo listo: hasta entonces la pantalla sigue sobre el anterior. Mejor esfuerzo: huérfano no escribe nada.
      if (replaceJobId && replaceJobId !== jobId) {void discard({ variables: { jobId: replaceJobId } }).catch(() => undefined)}
      return validated.job
    } catch (cause) {
      return fail(errorText(cause))
    }
  }, [append, create, discard, validate])

  /** Detiene la subida entre lotes; lo enviado queda en el borrador y se reemplaza al reintentar. */
  const cancel = useCallback(() => { run.current += 1; setPhase('cancelled') }, [])
  const reset = useCallback(() => { run.current += 1; setPhase('idle'); setProgress(NO_PROGRESS); setError(null) }, [])

  return { start, cancel, reset, phase, uploading: phase === 'creating' || phase === 'uploading' || phase === 'validating', progress, error }
}

/**
 * Avance del trabajo confirmado: suscripción y, si pasan 3 s sin eventos, consulta hasta que termine.
 * Al terminar renueva el directorio de proveedores en caché.
 * @param jobId Trabajo confirmado; null no sigue nada.
 * @returns Avance, trabajo con su reporte y si se perdió la conexión.
 */
export const useSupplierImportProgress = (jobId: string | null) => {
  const client = useApolloClient()
  const { data, refetch } = useQuery(GET_SUPPLIER_IMPORT, { variables: { id: jobId }, skip: !jobId, fetchPolicy: 'cache-and-network' })
  const subscription = useSubscription(SUPPLIER_IMPORT_PROGRESS, { variables: { jobId }, skip: !jobId })
  const job = (data?.supplierImport as SupplierImportPayload | undefined)?.job ?? null
  const received = (subscription.data?.supplierImportProgress ?? null) as SupplierImportProgress | null
  /** Último evento de un intento ya cerrado: tras «Reintentar» no dice nada del nuevo. */
  const closedEvent = useRef<SupplierImportProgress | null>(null)
  const wasFinal = useRef(false)
  const jobIsFinal = job !== null && SUPPLIER_IMPORT_FINAL_STATUSES.includes(job.status)
  if (job && !jobIsFinal && wasFinal.current) {closedEvent.current = received}
  if (job) {wasFinal.current = jobIsFinal}
  const event = received?.jobId === jobId && received !== closedEvent.current ? received : null
  const lastEventAt = useRef(0)
  const lastContactAt = useRef(0)
  const [disconnected, setDisconnected] = useState(false)
  useEffect(() => {
    if (!event) {return}
    lastEventAt.current = Date.now()
    lastContactAt.current = lastEventAt.current
    setDisconnected(false)
  }, [event])

  const isFinal = (status: SupplierImportProgress['status'] | undefined) => status !== undefined && SUPPLIER_IMPORT_FINAL_STATUSES.includes(status)
  const fromJob: SupplierImportProgress | null = job && { jobId: job.id, status: job.status, totalRows: job.totalRows, processedRows: job.processedRows, failedRows: job.failedRows }
  const eventFresher = event !== null && !isFinal(fromJob?.status) && (isFinal(event.status) || !fromJob || event.processedRows >= fromJob.processedRows)
  const progress = eventFresher ? event : fromJob
  const finished = isFinal(progress?.status)

  useEffect(() => {
    if (!jobId || finished) { setDisconnected(false); return undefined }
    let active = true
    lastContactAt.current = Date.now()
    const timer = setInterval(() => {
      if (Date.now() - lastEventAt.current < POLL_MS) {return}
      // Un servidor que no responde ni falla también es una conexión perdida.
      if (Date.now() - lastContactAt.current >= SILENCE_MS) {setDisconnected(true)}
      refetch().then(result => {
        if (!active) {return}
        if (!result.error && !result.errors?.length) {lastContactAt.current = Date.now()}
        setDisconnected(Boolean(result.error || result.errors?.length))
      }).catch(() => { if (active) {setDisconnected(true)} })
    }, POLL_MS)
    return () => { active = false; clearInterval(timer) }
  }, [finished, jobId, refetch])

  // Al terminar con esta pantalla abierta: el trabajo trae su reporte y el directorio muestra lo importado.
  const wasRunning = useRef(false)
  useEffect(() => {
    if (progress && !finished) { wasRunning.current = true; return }
    if (!finished || !wasRunning.current) {return}
    wasRunning.current = false
    void refetch().catch(() => undefined)
    // Vuelve a pedir los listados abiertos y olvida las páginas guardadas; sin ninguno abierto no consulta nada.
    void client.refetchQueries({ updateCache: cache => { cache.evict({ id: 'ROOT_QUERY', fieldName: DIRECTORY_FIELD }) } })
  }, [client, finished, progress, refetch])

  return { progress, job, finished, disconnected, percent: progress && progress.totalRows > 0 ? Math.min(100, Math.round((progress.processedRows / progress.totalRows) * 100)) : 0 }
}
