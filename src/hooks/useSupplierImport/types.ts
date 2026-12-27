/** Tipos espejo del contrato `supplier-imports.gql`. */

export type SupplierImportStatus = 'PENDING' | 'VALIDATING' | 'QUEUED' | 'PROCESSING' | 'COMPLETED' | 'COMPLETED_WITH_ERRORS' | 'CANCELLED' | 'FAILED'
export type SupplierImportRowKind = 'NEW' | 'EXISTING' | 'ARCHIVED' | 'CUSTOMER_ONLY' | 'DUPLICATE_IN_FILE'
export type SupplierImportRowState = 'READY' | 'BLOCKED' | 'NEEDS_DECISION' | 'SKIPPED' | 'DONE' | 'FAILED'
export type SupplierImportAction = 'CREATE' | 'UPDATE' | 'SKIP'
export type SupplierImportTemplateFormat = 'XLSX' | 'CSV'

export type SupplierImportFieldKey =
  | 'docType' | 'docNumber' | 'dv' | 'name' | 'tradeName' | 'kind' | 'email' | 'phone' | 'address' | 'municipality' | 'department' | 'contactName' | 'paymentTermDays' | 'notes'
  | 'vatResponsible' | 'incResponsible' | 'largeTaxpayer' | 'selfWithholder' | 'simpleRegime' | 'invoicingObligation'

export interface SupplierImportIssue { level: 'ERROR' | 'WARNING', code: string, field: SupplierImportFieldKey | null, message: string }
export interface SupplierImportChange { field: string, from: string | null, to: string }
export interface SupplierImportMunicipality { code: string, name: string, department: string }

export interface SupplierImportRow {
  id: string
  rowNumber: number
  /** Celdas del archivo tal como están en el borrador. */
  cells: Record<SupplierImportFieldKey, string | null>
  kind: SupplierImportRowKind
  state: SupplierImportRowState
  action: SupplierImportAction
  /** Documento interpretado («NIT 900373115-3»). */
  document: string | null
  personKind: 'NATURAL' | 'JURIDICA' | null
  match: { id: string, name: string } | null
  changes: SupplierImportChange[]
  issues: SupplierImportIssue[]
  municipalityLabel: string | null
  municipalityPending: string | null
  municipalityOptions: SupplierImportMunicipality[]
  thirdPartyId: string | null
  error: string | null
}

export interface SupplierImportSummary {
  totalRows: number
  newRows: number
  existingRows: number
  archivedRows: number
  customerRows: number
  duplicateRows: number
  errorRows: number
  decisionRows: number
  skippedRows: number
  toCreate: number
  toUpdate: number
  vatPendingRows: number
  unresolvedMunicipalities: Array<{ name: string, rows: number }>
}

export interface SupplierImportReport { created: number, updated: number, restored: number, skipped: number, failed: number, durationMs: number | null }

export interface SupplierImportJob {
  id: string
  status: SupplierImportStatus
  fileName: string
  totalRows: number
  processedRows: number
  failedRows: number
  createdByName: string | null
  createdAt: string
  confirmedAt: string | null
  finishedAt: string | null
  summary: SupplierImportSummary | null
  report: SupplierImportReport | null
  error: string | null
}

export interface SupplierImportPayload { success: boolean, message: string | null, code: string | null, job: SupplierImportJob | null }
export interface SupplierImportProgress { jobId: string, status: SupplierImportStatus, totalRows: number, processedRows: number, failedRows: number }

export interface SupplierImportRowFilter {
  kind?: SupplierImportRowKind | null
  state?: SupplierImportRowState | null
  municipality?: string | null
  vatPending?: boolean | null
  search?: string | null
}

export type SupplierImportRowInput = { rowNumber: number } & Partial<Record<SupplierImportFieldKey, string | null>>
export interface SupplierImportRowChange {
  action?: SupplierImportAction
  municipalityCode?: string
  /** Celdas corregidas; texto vacío = dejar vacía. */
  cells?: Array<{ field: SupplierImportFieldKey, value: string | null }>
}
export type SupplierImportRowPatch = { id: string } & SupplierImportRowChange

export const SUPPLIER_IMPORT_FINAL_STATUSES: readonly SupplierImportStatus[] = ['COMPLETED', 'COMPLETED_WITH_ERRORS', 'CANCELLED', 'FAILED']
/** El trabajo todavía es un borrador: nada se ha guardado (salvo `confirmedAt`: un reintento también se valida). */
export const SUPPLIER_IMPORT_DRAFT_STATUSES: readonly SupplierImportStatus[] = ['PENDING', 'VALIDATING']
export const SUPPLIER_IMPORT_BATCH_SIZE = 500
