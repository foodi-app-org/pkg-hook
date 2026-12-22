import { useApolloClient, useMutation, useQuery, useSubscription } from '@apollo/client'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import {
  APPEND_PRODUCT_IMPORT_ROWS,
  BULK_UPDATE_PRODUCT_IMPORT_ROWS,
  CANCEL_PRODUCT_IMPORT,
  CONFIRM_PRODUCT_IMPORT,
  CREATE_PRODUCT_IMPORT,
  DISCARD_PRODUCT_IMPORT,
  GET_PRODUCT_IMPORT,
  GET_PRODUCT_IMPORT_FAILED_ROWS,
  GET_PRODUCT_IMPORT_REPORT_FILE,
  GET_PRODUCT_IMPORT_ROW_COUNT,
  GET_PRODUCT_IMPORT_ROW_IDS,
  GET_PRODUCT_IMPORT_ROWS,
  GET_PRODUCT_IMPORT_TEMPLATE,
  GET_PRODUCT_IMPORTS,
  PRODUCT_IMPORT_PROGRESS,
  RETRY_PRODUCT_IMPORT,
  SET_PRODUCT_IMPORT_DOCUMENTS,
  SET_PRODUCT_IMPORT_TARGET_MARGIN,
  UPDATE_PRODUCT_IMPORT_ROWS,
  VALIDATE_PRODUCT_IMPORT
} from './queries'
import {
  PRODUCT_IMPORT_BATCH_SIZE,
  PRODUCT_IMPORT_DRAFT_STATUSES,
  PRODUCT_IMPORT_FINAL_STATUSES,
  type ProductImportBulkPatch,
  type ProductImportDocumentInput,
  type ProductImportFile,
  type ProductImportJob,
  type ProductImportJobPayload,
  type ProductImportProgress,
  type ProductImportRow,
  type ProductImportRowFilter,
  type ProductImportRowInput,
  type ProductImportRowPatch,
  type ProductImportSummary,
  type ProductImportTemplateFormat
} from './types'

export * from './file'
export * from './types'

/** Referencia estable: `?? []` crearía un arreglo nuevo por render y dispararía efectos en bucle. */
const EMPTY_LIST: never[] = []
const CONNECTION_ERROR = 'No se pudo conectar con el servidor. Revisa tu conexión e inténtalo de nuevo.'
const POLL_MS = 3000
const SILENCE_MS = 4 * POLL_MS
/** Consultas que dependen de las filas del borrador. */
const ROW_QUERIES = ['productImportRows', 'productImportRowCount', 'productImport']

const errorText = (error: unknown): string => error instanceof Error && error.message ? error.message : CONNECTION_ERROR
const failure = (message: string): ProductImportJobPayload => ({ success: false, message, code: 'CLIENT_ERROR', job: null })

// Quita filtros vacíos para que la variable sea estable y el servidor no reciba cadenas en blanco.
export const cleanProductImportFilter = (filter: ProductImportRowFilter | null | undefined): ProductImportRowFilter => {
  const clean: ProductImportRowFilter = {}
  if (!filter) {return clean}
  if (filter.kind) {clean.kind = filter.kind}
  if (filter.state) {clean.state = filter.state}
  if (filter.stockMode) {clean.stockMode = filter.stockMode}
  if (filter.issueLevel) {clean.issueLevel = filter.issueLevel}
  if (filter.unresolvedCategory) {clean.unresolvedCategory = true}
  if (filter.existingDecision) {clean.existingDecision = filter.existingDecision}
  if (filter.profitStatus) {clean.profitStatus = filter.profitStatus}
  if (filter.category?.trim()) {clean.category = filter.category.trim()}
  if (filter.supplier?.trim()) {clean.supplier = filter.supplier.trim()}
  if (filter.search?.trim()) {clean.search = filter.search.trim()}
  return clean
}

/* ------------------------------------------------------------------ Archivos (plantilla, fallidas, reporte) */

export const base64ToBlob = (contentBase64: string, mimeType: string): Blob => {
  const binary = atob(contentBase64)
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index += 1) {bytes[index] = binary.charCodeAt(index)}
  return new Blob([bytes], { type: mimeType })
}

// Guarda en el equipo un archivo que el servidor entregó en base64. Solo navegador.
export const saveProductImportFile = (file: Pick<ProductImportFile, 'fileName' | 'mimeType' | 'contentBase64'>, fallbackName: string): boolean => {
  if (typeof document === 'undefined' || !file.contentBase64) {return false}
  const url = URL.createObjectURL(base64ToBlob(file.contentBase64, file.mimeType ?? 'application/octet-stream'))
  const link = document.createElement('a')
  link.href = url
  link.download = file.fileName ?? fallbackName
  document.body.appendChild(link)
  link.click()
  link.remove()
  URL.revokeObjectURL(url)
  return true
}

type FileKind = 'template' | 'failedRows' | 'report'

// Descarga de archivos generados por el servidor. `downloading` indica cuál está en curso.
export const useProductImportFiles = () => {
  const client = useApolloClient()
  const [downloading, setDownloading] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const run = useCallback(async (kind: FileKind, variables: Record<string, string>, fallbackName: string, token: string): Promise<boolean> => {
    setDownloading(token)
    setError(null)
    try {
      const query = kind === 'template' ? GET_PRODUCT_IMPORT_TEMPLATE : kind === 'failedRows' ? GET_PRODUCT_IMPORT_FAILED_ROWS : GET_PRODUCT_IMPORT_REPORT_FILE
      const field = kind === 'template' ? 'productImportTemplate' : kind === 'failedRows' ? 'productImportFailedRows' : 'productImportReportFile'
      const { data } = await client.query<Record<string, ProductImportFile | undefined>>({ query, variables, fetchPolicy: 'no-cache' })
      const file = data?.[field]
      if (!file?.success || !saveProductImportFile(file, fallbackName)) {
        setError(file?.message ?? 'No se pudo generar el archivo.')
        return false
      }
      return true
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
    downloadTemplate: (format: ProductImportTemplateFormat) => run('template', { format }, format === 'CSV' ? 'plantilla-productos.csv' : 'plantilla-productos.xlsx', format),
    downloadFailedRows: (jobId: string) => run('failedRows', { jobId }, 'productos-con-error.csv', 'failedRows'),
    downloadReport: (jobId: string) => run('report', { jobId }, 'reporte-importacion.csv', 'report')
  }
}

// Plantilla con las categorías, proveedores e impuestos vigentes del comercio.
export const useProductImportTemplate = () => {
  const { downloadTemplate, downloading, error } = useProductImportFiles()
  return { download: downloadTemplate, downloading: downloading as ProductImportTemplateFormat | null, loading: downloading !== null, error }
}

/* ------------------------------------------------------------------ Consultas */

export const useProductImport = (jobId?: string | null) => {
  const { data, loading, error, refetch } = useQuery(GET_PRODUCT_IMPORT, { variables: { id: jobId }, skip: !jobId, fetchPolicy: 'cache-and-network' })
  const payload = data?.productImport as ProductImportJobPayload | undefined
  const job = payload?.job ?? null
  return {
    job,
    summary: (job?.summary ?? null) as ProductImportSummary | null,
    /** true cuando el servidor respondió y el trabajo no existe (descartado o de otro comercio). */
    missing: Boolean(jobId) && Boolean(payload) && !job,
    errorMessage: error?.message ?? (payload?.success === false ? String(payload.message ?? '') : null),
    loading,
    refetch
  }
}

export const useProductImports = ({ limit = 20, offset = 0 }: { limit?: number, offset?: number } = {}, skip = false) => {
  const { data, loading, error, refetch } = useQuery(GET_PRODUCT_IMPORTS, { variables: { limit, offset }, skip, fetchPolicy: 'cache-and-network' })
  const page = data?.productImports
  return {
    items: (page?.items ?? EMPTY_LIST) as ProductImportJob[],
    total: Number(page?.total ?? 0),
    errorMessage: error?.message ?? (page?.success === false ? String(page.message ?? '') : null),
    loading,
    refetch
  }
}

// Filas del borrador, filtradas y paginadas en el servidor. Mientras llega otra página se conservan las anteriores.
export const useProductImportRows = (jobId: string | null | undefined, filter: ProductImportRowFilter | null = null, page: { limit?: number, offset?: number } = {}) => {
  const clean = useMemo(() => cleanProductImportFilter(filter), [filter])
  const { data, previousData, loading, error, refetch } = useQuery(GET_PRODUCT_IMPORT_ROWS, {
    variables: { jobId, filter: clean, limit: page.limit ?? 50, offset: page.offset ?? 0 },
    skip: !jobId,
    fetchPolicy: 'cache-and-network',
    notifyOnNetworkStatusChange: true
  })
  const result = (data ?? previousData)?.productImportRows
  return {
    items: (result?.items ?? EMPTY_LIST) as ProductImportRow[],
    total: Number(result?.total ?? 0),
    errorMessage: error?.message ?? (result?.success === false ? String(result.message ?? '') : null),
    loading,
    refetch
  }
}

// Cuántas filas cumplen un filtro, sin traerlas (bloqueadas, por decidir…).
export const useProductImportRowCount = (jobId: string | null | undefined, filter: ProductImportRowFilter, skip = false) => {
  const clean = useMemo(() => cleanProductImportFilter(filter), [filter])
  const { data, loading, refetch } = useQuery(GET_PRODUCT_IMPORT_ROW_COUNT, { variables: { jobId, filter: clean }, skip: skip || !jobId, fetchPolicy: 'cache-and-network' })
  return { total: data?.productImportRows ? Number(data.productImportRows.total ?? 0) : null, loading, refetch }
}

/* ------------------------------------------------------------------ Mutaciones */

export const useProductImportMutations = () => {
  const client = useApolloClient()
  const [updateRows, updateState] = useMutation(UPDATE_PRODUCT_IMPORT_ROWS, { refetchQueries: ROW_QUERIES })
  const [bulkUpdate, bulkState] = useMutation(BULK_UPDATE_PRODUCT_IMPORT_ROWS, { refetchQueries: ROW_QUERIES })
  const [setDocuments, documentsState] = useMutation(SET_PRODUCT_IMPORT_DOCUMENTS, { refetchQueries: ROW_QUERIES })
  const [validate, validateState] = useMutation(VALIDATE_PRODUCT_IMPORT, { refetchQueries: ROW_QUERIES })
  const [confirm, confirmState] = useMutation(CONFIRM_PRODUCT_IMPORT, { refetchQueries: ['productImport', 'productImports'] })
  const [cancel, cancelState] = useMutation(CANCEL_PRODUCT_IMPORT, { refetchQueries: ['productImport', 'productImports'] })
  const [retry, retryState] = useMutation(RETRY_PRODUCT_IMPORT, { refetchQueries: ['productImport', 'productImports'] })
  const [discard, discardState] = useMutation(DISCARD_PRODUCT_IMPORT, { refetchQueries: ['productImports'] })
  const [setMargin, marginState] = useMutation(SET_PRODUCT_IMPORT_TARGET_MARGIN, { refetchQueries: ROW_QUERIES })

  // Nunca rechaza: un fallo de red vuelve como `success: false` con mensaje para mostrar.
  const call = async (run: () => Promise<{ data?: Record<string, ProductImportJobPayload | undefined> | null }>, field: string): Promise<ProductImportJobPayload> => {
    try {
      return (await run()).data?.[field] ?? failure(CONNECTION_ERROR)
    } catch (cause) {
      return failure(errorText(cause))
    }
  }

  // El patch masivo no puede escribir texto ni vaciar campos: se leen los identificadores del filtro y se envían patches por fila en lotes.
  // Los identificadores se leen completos antes de escribir, porque el cambio puede sacar las filas del filtro.
  const patchProductImportRowsByFilter = async (jobId: string, filter: ProductImportRowFilter, patch: Omit<ProductImportRowPatch, 'id'>): Promise<ProductImportJobPayload> => {
    try {
      const ids: string[] = []
      for (let offset = 0, total = Infinity; offset < total; offset += PRODUCT_IMPORT_BATCH_SIZE) {
        const { data } = await client.query<{ productImportRows?: { success: boolean, message: string | null, total: number, items: Array<{ id: string }> } }>({
          query: GET_PRODUCT_IMPORT_ROW_IDS,
          variables: { jobId, filter: cleanProductImportFilter(filter), limit: PRODUCT_IMPORT_BATCH_SIZE, offset },
          fetchPolicy: 'no-cache'
        })
        const page = data?.productImportRows
        if (!page?.success) {return failure(page?.message ?? CONNECTION_ERROR)}
        ids.push(...page.items.map(item => item.id))
        total = page.total
        if (page.items.length === 0) {break}
      }
      let last: ProductImportJobPayload = { success: true, message: null, code: null, job: null }
      for (let offset = 0; offset < ids.length; offset += PRODUCT_IMPORT_BATCH_SIZE) {
        const patches = ids.slice(offset, offset + PRODUCT_IMPORT_BATCH_SIZE).map(id => ({ ...patch, id }))
        last = await call(() => updateRows({ variables: { jobId, patches } }), 'updateProductImportRows')
        if (!last.success) {return last}
      }
      return last
    } catch (cause) {
      return failure(errorText(cause))
    }
  }

  return {
    patchProductImportRowsByFilter,
    updateProductImportRows: (jobId: string, patches: ProductImportRowPatch[]) => call(() => updateRows({ variables: { jobId, patches } }), 'updateProductImportRows'),
    bulkUpdateProductImportRows: (jobId: string, patch: ProductImportBulkPatch) =>
      call(() => bulkUpdate({ variables: { jobId, patch: { ...patch, filter: cleanProductImportFilter(patch.filter) } } }), 'bulkUpdateProductImportRows'),
    setProductImportDocuments: (jobId: string, documents: ProductImportDocumentInput[]) => call(() => setDocuments({ variables: { jobId, documents } }), 'setProductImportDocuments'),
    validateProductImport: (jobId: string) => call(() => validate({ variables: { jobId } }), 'validateProductImport'),
    confirmProductImport: (jobId: string, onlyValid = false) => call(() => confirm({ variables: { jobId, onlyValid } }), 'confirmProductImport'),
    cancelProductImport: (jobId: string) => call(() => cancel({ variables: { jobId } }), 'cancelProductImport'),
    retryProductImport: (jobId: string) => call(() => retry({ variables: { jobId } }), 'retryProductImport'),
    discardProductImport: (jobId: string) => call(() => discard({ variables: { jobId } }), 'discardProductImport'),
    // Porcentaje 0–100 en texto, o null para quitar el margen objetivo.
    setProductImportTargetMargin: (percent: string | null) => call(() => setMargin({ variables: { percent } }), 'setProductImportTargetMargin'),
    saving: updateState.loading || bulkState.loading || documentsState.loading || validateState.loading || confirmState.loading ||
      cancelState.loading || retryState.loading || discardState.loading || marginState.loading
  }
}

/* ------------------------------------------------------------------ Borrador: crear, subir por lotes y validar */

export type ProductImportDraftPhase = 'idle' | 'creating' | 'uploading' | 'validating' | 'done' | 'cancelled' | 'error'

export interface ProductImportDraftProgress {
  sent: number
  total: number
  /** 0–100, entero. */
  percent: number
}

export interface ProductImportDraftInput {
  /** Clave estable del archivo (`productImportKey`). Guárdala junto al `jobId` para reanudar. */
  idempotencyKey: string
  fileName: string
  rows: ProductImportRowInput[]
  /** Borrador anterior que este reemplaza; se descarta cuando el nuevo ya existe. */
  replaceJobId?: string | null
}

const NO_PROGRESS: ProductImportDraftProgress = { sent: 0, total: 0, percent: 0 }

export const useProductImportDraft = () => {
  const [create] = useMutation(CREATE_PRODUCT_IMPORT)
  const [append] = useMutation(APPEND_PRODUCT_IMPORT_ROWS)
  const [validate] = useMutation(VALIDATE_PRODUCT_IMPORT, { refetchQueries: ROW_QUERIES })
  const [discard] = useMutation(DISCARD_PRODUCT_IMPORT)
  const [phase, setPhase] = useState<ProductImportDraftPhase>('idle')
  const [job, setJob] = useState<ProductImportJob | null>(null)
  const [progress, setProgress] = useState<ProductImportDraftProgress>(NO_PROGRESS)
  const [error, setError] = useState<string | null>(null)
  /** Cada ejecución tiene su número: cancelar o reiniciar invalida la que esté en curso. */
  const run = useRef(0)
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false; run.current += 1 }
  }, [])

  const start = useCallback(async ({ idempotencyKey, fileName, rows, replaceJobId = null }: ProductImportDraftInput): Promise<ProductImportJob | null> => {
    const current = run.current + 1
    run.current = current
    const active = () => mounted.current && run.current === current
    const fail = (message: string | null | undefined): null => {
      if (active()) { setError(message || CONNECTION_ERROR); setPhase('error') }
      return null
    }
    setError(null)
    setJob(null)
    setProgress({ sent: 0, total: rows.length, percent: 0 })
    setPhase('creating')
    try {
      const open = async (key: string) => (await create({ variables: { idempotencyKey: key, fileName } })).data?.createProductImport as ProductImportJobPayload | undefined
      let created = await open(idempotencyKey)
      // La misma clave devuelve el mismo trabajo: si ese ya se confirmó o se canceló, este archivo empieza un borrador nuevo.
      if (created?.success && created.job && !PRODUCT_IMPORT_DRAFT_STATUSES.includes(created.job.status)) {
        created = await open(`${idempotencyKey}-${Date.now().toString(36)}`)
      }
      if (!created?.success || !created.job) {return fail(created?.message)}
      const jobId = created.job.id
      if (!active()) {return null}
      if (replaceJobId && replaceJobId !== jobId) {
        // Mejor esfuerzo: un borrador huérfano no escribe nada en el catálogo.
        void discard({ variables: { jobId: replaceJobId } }).catch(() => undefined)
      }

      setPhase('uploading')
      for (let offset = 0; offset < rows.length; offset += PRODUCT_IMPORT_BATCH_SIZE) {
        const batch = rows.slice(offset, offset + PRODUCT_IMPORT_BATCH_SIZE)
        // Repetir un rowNumber lo reemplaza: reintentar un lote tras un corte de red no duplica filas.
        const send = async () => (await append({ variables: { jobId, rows: batch } })).data?.appendProductImportRows as ProductImportJobPayload | undefined
        let appended: ProductImportJobPayload | undefined
        try {
          appended = await send()
        } catch {
          if (!active()) {return null}
          appended = await send()
        }
        if (!active()) {return null}
        if (!appended?.success) {return fail(appended?.message)}
        const sent = Math.min(rows.length, offset + batch.length)
        setProgress({ sent, total: rows.length, percent: Math.round((sent / rows.length) * 100) })
      }

      setPhase('validating')
      const validated = (await validate({ variables: { jobId } })).data?.validateProductImport as ProductImportJobPayload | undefined
      if (!active()) {return null}
      if (!validated?.success || !validated.job) {return fail(validated?.message)}
      setJob(validated.job)
      setPhase('done')
      return validated.job
    } catch (cause) {
      return fail(errorText(cause))
    }
  }, [append, create, discard, validate])

  /** Detiene la subida entre lotes. Las filas ya enviadas quedan en el borrador y se reemplazan al reintentar. */
  const cancel = useCallback(() => {
    run.current += 1
    setPhase(current => current === 'creating' || current === 'uploading' || current === 'validating' ? 'cancelled' : current)
  }, [])

  const reset = useCallback(() => {
    run.current += 1
    setPhase('idle')
    setJob(null)
    setProgress(NO_PROGRESS)
    setError(null)
  }, [])

  return {
    start,
    cancel,
    reset,
    phase,
    job,
    summary: job?.summary ?? null,
    uploading: phase === 'creating' || phase === 'uploading' || phase === 'validating',
    progress,
    error
  }
}

/* ------------------------------------------------------------------ Progreso del procesamiento */

 // Avance del trabajo confirmado. Usa la suscripción y, si pasan 3 s sin eventos (sin WebSocket, reconexión),
 // consulta el trabajo hasta que llegue a un estado final.
export const useProductImportProgress = (jobId?: string | null, { enabled = true }: { enabled?: boolean } = {}) => {
  const skip = !jobId || !enabled
  const { data, refetch } = useQuery(GET_PRODUCT_IMPORT, { variables: { id: jobId }, skip, fetchPolicy: 'cache-and-network' })
  const subscription = useSubscription(PRODUCT_IMPORT_PROGRESS, { variables: { jobId }, skip })
  const job = ((data?.productImport as ProductImportJobPayload | undefined)?.job ?? null) as ProductImportJob | null
  const event = (subscription.data?.productImportProgress ?? null) as ProductImportProgress | null
  const lastEventAt = useRef(0)
  const lastContactAt = useRef(0)
  const [disconnected, setDisconnected] = useState(false)
  useEffect(() => {
    if (!event) {return}
    lastEventAt.current = Date.now()
    lastContactAt.current = lastEventAt.current
    setDisconnected(false)
  }, [event])

  const fromJob: ProductImportProgress | null = job ? { jobId: job.id, status: job.status, totalRows: job.totalRows, processedRows: job.processedRows, failedRows: job.failedRows } : null
  const fresher = event && event.jobId === jobId && (!fromJob || PRODUCT_IMPORT_FINAL_STATUSES.includes(event.status) || event.processedRows >= fromJob.processedRows)
  const progress = fromJob && PRODUCT_IMPORT_FINAL_STATUSES.includes(fromJob.status) ? fromJob : fresher ? event : fromJob
  const finished = progress ? PRODUCT_IMPORT_FINAL_STATUSES.includes(progress.status) : false

  useEffect(() => {
    if (skip || finished) { setDisconnected(false); return undefined }
    let active = true
    lastContactAt.current = Date.now()
    const timer = setInterval(() => {
      if (Date.now() - lastEventAt.current < POLL_MS) {return}
      // Un servidor que no responde ni falla también es una conexión perdida.
      if (Date.now() - lastContactAt.current >= SILENCE_MS) {setDisconnected(true)}
      refetch().then(result => {
        if (!active) {return}
        if (result.error || result.errors?.length) { setDisconnected(true); return }
        lastContactAt.current = Date.now()
        setDisconnected(false)
      }).catch(() => { if (active) {setDisconnected(true)} })
    }, POLL_MS)
    return () => { active = false; clearInterval(timer) }
  }, [finished, refetch, skip])

  // Al terminar, el trabajo en caché debe traer el reporte final.
  const eventFinished = event ? PRODUCT_IMPORT_FINAL_STATUSES.includes(event.status) : false
  useEffect(() => {
    if (!skip && eventFinished) {void refetch().catch(() => undefined)}
  }, [eventFinished, refetch, skip])

  return {
    progress,
    job,
    finished,
    /** El servidor no responde: el avance mostrado es el último conocido. Se quita solo al volver la conexión. */
    disconnected,
    percent: progress && progress.totalRows > 0 ? Math.min(100, Math.round((progress.processedRows / progress.totalRows) * 100)) : 0,
    refetch
  }
}
