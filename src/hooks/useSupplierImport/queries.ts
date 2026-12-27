import { gql } from '@apollo/client'

import { SUPPLIER_IMPORT_FIELDS } from './file'

const RESULT = 'success message code'
const JOB_LIST_FIELDS = 'id status fileName totalRows processedRows failedRows createdByName createdAt confirmedAt finishedAt error'
const JOB_FIELDS = `
  ${JOB_LIST_FIELDS}
  summary {
    totalRows newRows existingRows archivedRows customerRows duplicateRows errorRows decisionRows skippedRows toCreate toUpdate vatPendingRows
    unresolvedMunicipalities { name rows }
  }
  report { created updated restored skipped failed durationMs }
`
const ROW_FIELDS = `
  id rowNumber kind state action document personKind municipalityLabel municipalityPending thirdPartyId error
  cells { ${SUPPLIER_IMPORT_FIELDS.map(field => field.key).join(' ')} }
  match { id name } changes { field from to } issues { level code field message } municipalityOptions { code name department }
`
const FILE_FIELDS = `${RESULT} fileName mimeType contentBase64`
const JOB_PAYLOAD = `${RESULT} job { ${JOB_FIELDS} }`

export const GET_SUPPLIER_IMPORT = gql`
  query supplierImport($id: ID!) { supplierImport(id: $id) { ${JOB_PAYLOAD} } }
`
export const GET_SUPPLIER_IMPORT_ROWS = gql`
  query supplierImportRows($jobId: ID!, $filter: SupplierImportRowFilter, $limit: Int, $offset: Int) {
    supplierImportRows(jobId: $jobId, filter: $filter, limit: $limit, offset: $offset) { ${RESULT} total items { ${ROW_FIELDS} } }
  }
`
export const GET_SUPPLIER_IMPORTS = gql`
  query supplierImports($limit: Int, $offset: Int) { supplierImports(limit: $limit, offset: $offset) { ${RESULT} total items { ${JOB_LIST_FIELDS} } } }
`
export const GET_SUPPLIER_IMPORT_TEMPLATE = gql`
  query supplierImportTemplate($format: SupplierImportTemplateFormat!) { supplierImportTemplate(format: $format) { ${FILE_FIELDS} } }
`
export const GET_SUPPLIER_IMPORT_FAILED_ROWS = gql`
  query supplierImportFailedRows($jobId: ID!) { supplierImportFailedRows(jobId: $jobId) { ${FILE_FIELDS} } }
`
export const GET_SUPPLIER_IMPORT_REPORT_FILE = gql`
  query supplierImportReportFile($jobId: ID!) { supplierImportReportFile(jobId: $jobId) { ${FILE_FIELDS} } }
`

export const CREATE_SUPPLIER_IMPORT = gql`
  mutation createSupplierImport($idempotencyKey: String!, $fileName: String!) {
    createSupplierImport(idempotencyKey: $idempotencyKey, fileName: $fileName) { ${RESULT} job { id status } }
  }
`
/** Respuesta mínima: se llama una vez por lote. */
export const APPEND_SUPPLIER_IMPORT_ROWS = gql`
  mutation appendSupplierImportRows($jobId: ID!, $rows: [SupplierImportRowInput!]!) {
    appendSupplierImportRows(jobId: $jobId, rows: $rows) { ${RESULT} job { id status totalRows } }
  }
`
export const VALIDATE_SUPPLIER_IMPORT = gql`
  mutation validateSupplierImport($jobId: ID!) { validateSupplierImport(jobId: $jobId) { ${JOB_PAYLOAD} } }
`
export const UPDATE_SUPPLIER_IMPORT_ROWS = gql`
  mutation updateSupplierImportRows($jobId: ID!, $patches: [SupplierImportRowPatch!]!) {
    updateSupplierImportRows(jobId: $jobId, patches: $patches) { ${JOB_PAYLOAD} }
  }
`
export const BULK_UPDATE_SUPPLIER_IMPORT_ROWS = gql`
  mutation bulkUpdateSupplierImportRows($jobId: ID!, $filter: SupplierImportRowFilter!, $change: SupplierImportChangeInput!) {
    bulkUpdateSupplierImportRows(jobId: $jobId, filter: $filter, change: $change) { ${JOB_PAYLOAD} }
  }
`
export const CONFIRM_SUPPLIER_IMPORT = gql`
  mutation confirmSupplierImport($jobId: ID!, $onlyValid: Boolean) { confirmSupplierImport(jobId: $jobId, onlyValid: $onlyValid) { ${JOB_PAYLOAD} } }
`
export const CANCEL_SUPPLIER_IMPORT = gql`
  mutation cancelSupplierImport($jobId: ID!) { cancelSupplierImport(jobId: $jobId) { ${JOB_PAYLOAD} } }
`
export const RETRY_SUPPLIER_IMPORT = gql`
  mutation retrySupplierImport($jobId: ID!) { retrySupplierImport(jobId: $jobId) { ${JOB_PAYLOAD} } }
`
export const DISCARD_SUPPLIER_IMPORT = gql`
  mutation discardSupplierImport($jobId: ID!) { discardSupplierImport(jobId: $jobId) { ${RESULT} job { id status } } }
`
export const SUPPLIER_IMPORT_PROGRESS = gql`
  subscription supplierImportProgress($jobId: ID!) {
    supplierImportProgress(jobId: $jobId) { jobId status totalRows processedRows failedRows }
  }
`
