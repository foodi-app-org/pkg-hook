import { gql } from '@apollo/client'

const RESULT = 'success message code'
const TAX_BUCKET = 'taxCode label rows saleBase taxAmount'
const SUMMARY_FIELDS = `
  totalRows newRows existingRows duplicateRows ambiguousRows errorRows warningRows decisionRows skippedRows
  toCreate toUpdate unitsIn purchases
  unresolvedCategories { name rows } unresolvedSuppliers { name rows }
  investment potentialSale potentialProfit weightedMarginPercent lossRows unknownProfitRows
  taxDistribution { ${TAX_BUCKET} } targetMarginPercent
  fileCategories { name rows } fileSuppliers { name rows } categoriesToCreate supplierLinks
`
const REPORT_FIELDS = `
  created updated skipped failed categoriesCreated supplierLinks unitsIn inventoryValue potentialSale potentialProfit
  weightedMarginPercent lossRows stockMovements purchasesRegistered journalEntries durationMs taxDistribution { ${TAX_BUCKET} }
`
const JOB_FIELDS = `
  id status fileName totalRows processedRows failedRows createdBy createdByName createdAt confirmedAt finishedAt error
  summary { ${SUMMARY_FIELDS} }
  documents { key supplierId supplierName docKind docPrefix docNumber issueDate dueDate }
  report { ${REPORT_FIELDS} }
`
/** El historial no necesita resumen ni reporte completos. */
const JOB_LIST_FIELDS = 'id status fileName totalRows processedRows failedRows createdBy createdByName createdAt confirmedAt finishedAt error'
const ROW_FIELDS = `
  id rowNumber name barcode sku category salePrice unitCost quantity supplier supplierSku taxCode purchaseTaxCode costIncludesTax purchaseDestination
  kind state action stockMode quantityMode updateFields matchProductId
  matches { productId name sku barcode reason exact stock salePrice }
  categoryId createCategory supplierId linkSupplier documentKey adjustReason currentStock resultingStock
  issues { level code field message }
  profit {
    status taxCode taxLabel taxRate priceIncludesTax salePrice saleBase taxAmount unitCost valuedUnitCost
    grossProfitUnit marginPercent investment potentialSale potentialProfit
  }
  productId error
`
const FILE_FIELDS = `${RESULT} fileName mimeType contentBase64`
const JOB_PAYLOAD = `${RESULT} job { ${JOB_FIELDS} }`

export const GET_PRODUCT_IMPORT_TEMPLATE = gql`
  query productImportTemplate($format: ProductImportTemplateFormat!) { productImportTemplate(format: $format) { ${FILE_FIELDS} } }
`
export const GET_PRODUCT_IMPORT = gql`
  query productImport($id: ID!) { productImport(id: $id) { ${JOB_PAYLOAD} } }
`
export const GET_PRODUCT_IMPORT_ROWS = gql`
  query productImportRows($jobId: ID!, $filter: ProductImportRowFilter, $limit: Int, $offset: Int) {
    productImportRows(jobId: $jobId, filter: $filter, limit: $limit, offset: $offset) { ${RESULT} total items { ${ROW_FIELDS} } }
  }
`
/** Solo el total del filtro: sirve para contar filas bloqueadas o por decidir sin traerlas. */
export const GET_PRODUCT_IMPORT_ROW_COUNT = gql`
  query productImportRowCount($jobId: ID!, $filter: ProductImportRowFilter) {
    productImportRows(jobId: $jobId, filter: $filter, limit: 1, offset: 0) { ${RESULT} total }
  }
`
/** Identificadores de las filas de un filtro, para cambios que el patch masivo no cubre. */
export const GET_PRODUCT_IMPORT_ROW_IDS = gql`
  query productImportRowIds($jobId: ID!, $filter: ProductImportRowFilter, $limit: Int, $offset: Int) {
    productImportRows(jobId: $jobId, filter: $filter, limit: $limit, offset: $offset) { ${RESULT} total items { id } }
  }
`
export const GET_PRODUCT_IMPORTS = gql`
  query productImports($limit: Int, $offset: Int) { productImports(limit: $limit, offset: $offset) { ${RESULT} total items { ${JOB_LIST_FIELDS} } } }
`
export const GET_PRODUCT_IMPORT_FAILED_ROWS = gql`
  query productImportFailedRows($jobId: ID!) { productImportFailedRows(jobId: $jobId) { ${FILE_FIELDS} } }
`
export const GET_PRODUCT_IMPORT_REPORT_FILE = gql`
  query productImportReportFile($jobId: ID!) { productImportReportFile(jobId: $jobId) { ${FILE_FIELDS} } }
`

export const CREATE_PRODUCT_IMPORT = gql`
  mutation createProductImport($idempotencyKey: String!, $fileName: String!) {
    createProductImport(idempotencyKey: $idempotencyKey, fileName: $fileName) { ${JOB_PAYLOAD} }
  }
`
/** Respuesta mínima: se llama una vez por lote y el resumen solo existe tras validar. */
export const APPEND_PRODUCT_IMPORT_ROWS = gql`
  mutation appendProductImportRows($jobId: ID!, $rows: [ProductImportRowInput!]!) {
    appendProductImportRows(jobId: $jobId, rows: $rows) { ${RESULT} job { id status totalRows } }
  }
`
export const VALIDATE_PRODUCT_IMPORT = gql`
  mutation validateProductImport($jobId: ID!) { validateProductImport(jobId: $jobId) { ${JOB_PAYLOAD} } }
`
export const UPDATE_PRODUCT_IMPORT_ROWS = gql`
  mutation updateProductImportRows($jobId: ID!, $patches: [ProductImportRowPatch!]!) {
    updateProductImportRows(jobId: $jobId, patches: $patches) { ${JOB_PAYLOAD} }
  }
`
export const BULK_UPDATE_PRODUCT_IMPORT_ROWS = gql`
  mutation bulkUpdateProductImportRows($jobId: ID!, $patch: ProductImportBulkPatch!) {
    bulkUpdateProductImportRows(jobId: $jobId, patch: $patch) { ${JOB_PAYLOAD} }
  }
`
export const SET_PRODUCT_IMPORT_DOCUMENTS = gql`
  mutation setProductImportDocuments($jobId: ID!, $documents: [ProductImportDocumentInput!]!) {
    setProductImportDocuments(jobId: $jobId, documents: $documents) { ${JOB_PAYLOAD} }
  }
`
export const CONFIRM_PRODUCT_IMPORT = gql`
  mutation confirmProductImport($jobId: ID!, $onlyValid: Boolean) { confirmProductImport(jobId: $jobId, onlyValid: $onlyValid) { ${JOB_PAYLOAD} } }
`
export const CANCEL_PRODUCT_IMPORT = gql`
  mutation cancelProductImport($jobId: ID!) { cancelProductImport(jobId: $jobId) { ${JOB_PAYLOAD} } }
`
export const RETRY_PRODUCT_IMPORT = gql`
  mutation retryProductImport($jobId: ID!) { retryProductImport(jobId: $jobId) { ${JOB_PAYLOAD} } }
`
export const DISCARD_PRODUCT_IMPORT = gql`
  mutation discardProductImport($jobId: ID!) { discardProductImport(jobId: $jobId) { ${RESULT} job { id status } } }
`
export const SET_PRODUCT_IMPORT_TARGET_MARGIN = gql`
  mutation setProductImportTargetMargin($percent: String) { setProductImportTargetMargin(percent: $percent) { ${JOB_PAYLOAD} } }
`

export const PRODUCT_IMPORT_PROGRESS = gql`
  subscription productImportProgress($jobId: ID!) {
    productImportProgress(jobId: $jobId) { jobId status totalRows processedRows failedRows }
  }
`
