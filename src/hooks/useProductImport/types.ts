/** Tipos espejo del contrato `product-imports.gql`. Los montos viajan como decimales canónicos en texto. */

export type ProductImportStatus = 'PENDING' | 'VALIDATING' | 'QUEUED' | 'PROCESSING' | 'COMPLETED' | 'COMPLETED_WITH_ERRORS' | 'CANCELLED' | 'FAILED'
export type ProductImportRowKind = 'NEW' | 'EXISTING' | 'DUPLICATE_IN_FILE' | 'AMBIGUOUS'
export type ProductImportRowState = 'READY' | 'BLOCKED' | 'NEEDS_DECISION' | 'SKIPPED' | 'PROCESSING' | 'DONE' | 'FAILED'
export type ProductImportAction = 'CREATE' | 'UPDATE' | 'SKIP'
export type ProductImportStockMode = 'NONE' | 'OPENING' | 'PURCHASE' | 'ADJUST'
export type ProductImportQuantityMode = 'ADD' | 'SET'
export type ProductImportField = 'NAME' | 'SALE_PRICE' | 'CATEGORY' | 'TAX' | 'BARCODE'
export type ProductImportIssueLevel = 'ERROR' | 'WARNING'
export type ProductImportProfitStatus = 'LOSS' | 'ZERO' | 'BELOW_TARGET' | 'OK' | 'UNKNOWN'
export type ProductImportTemplateFormat = 'XLSX' | 'CSV'

export interface ProductImportIssue {
  level: ProductImportIssueLevel
  code: string
  field: string | null
  message: string
}

export interface ProductImportMatch {
  productId: string
  name: string
  sku: string | null
  barcode: string | null
  /** BARCODE | SKU | SUPPLIER_SKU | NAME */
  reason: string
  exact: boolean
  stock: number
  salePrice: string | null
}

export interface ProductImportProfit {
  status: ProductImportProfitStatus
  taxCode: string | null
  taxLabel: string | null
  taxRate: string | null
  priceIncludesTax: boolean | null
  salePrice: string | null
  saleBase: string | null
  taxAmount: string | null
  unitCost: string | null
  valuedUnitCost: string | null
  grossProfitUnit: string | null
  marginPercent: string | null
  investment: string | null
  potentialSale: string | null
  potentialProfit: string | null
}

/** Campos de texto de una fila que vienen del archivo. */
export interface ProductImportRowData {
  name: string | null
  barcode: string | null
  sku: string | null
  category: string | null
  salePrice: string | null
  unitCost: string | null
  quantity: number | null
  supplier: string | null
  supplierSku: string | null
  /** Impuesto de VENTA del producto. */
  taxCode: string | null
  /** Impuesto de la línea de COMPRA (celda «IVA de compra»). Vacío = no declarado; independiente del de venta. */
  purchaseTaxCode: string | null
  /** Celda «Costo incluye IVA» del archivo: «Sí» / «No». */
  costIncludesTax: string | null
  /** Celda «Preparado o comprado». Solo se envía; las filas del servidor no la devuelven. */
  supplyType?: string | null
}

export type ProductImportFieldKey = keyof ProductImportRowData

/** Destinación de la línea de compra; misma regla que la factura manual. */
export type ProductImportPurchaseDestination = 'TAXED' | 'EXEMPT' | 'EXCLUDED'

export interface ProductImportRow extends Omit<ProductImportRowData, 'costIncludesTax'> {
  /** Ya interpretado por el servidor: true = el costo incluye el impuesto de compra. */
  costIncludesTax: boolean | null
  purchaseDestination: ProductImportPurchaseDestination | null
  id: string
  rowNumber: number
  kind: ProductImportRowKind
  state: ProductImportRowState
  action: ProductImportAction
  stockMode: ProductImportStockMode
  quantityMode: ProductImportQuantityMode
  updateFields: ProductImportField[]
  matchProductId: string | null
  matches: ProductImportMatch[]
  categoryId: string | null
  createCategory: boolean
  supplierId: string | null
  linkSupplier: boolean
  documentKey: string | null
  /** Motivo de la baja cuando stockMode es ADJUST. */
  adjustReason: string | null
  currentStock: number | null
  resultingStock: number | null
  issues: ProductImportIssue[]
  profit: ProductImportProfit | null
  productId: string | null
  error: string | null
}

export interface ProductImportDocument {
  key: string
  supplierId: string
  supplierName: string | null
  docKind: string
  docPrefix: string | null
  docNumber: string
  issueDate: string
  dueDate: string | null
}

export interface ProductImportNameCount { name: string, rows: number }

export interface ProductImportTaxBucket {
  taxCode: string | null
  label: string
  rows: number
  saleBase: string
  taxAmount: string
}

export interface ProductImportSummary {
  totalRows: number
  newRows: number
  existingRows: number
  duplicateRows: number
  ambiguousRows: number
  errorRows: number
  warningRows: number
  decisionRows: number
  skippedRows: number
  toCreate: number
  toUpdate: number
  unitsIn: number
  purchases: number
  unresolvedCategories: ProductImportNameCount[]
  unresolvedSuppliers: ProductImportNameCount[]
  investment: string
  potentialSale: string
  potentialProfit: string | null
  weightedMarginPercent: string | null
  lossRows: number
  unknownProfitRows: number
  taxDistribution: ProductImportTaxBucket[]
  targetMarginPercent: string | null
  /** Nombres distintos de categoría del archivo con su número de filas. */
  fileCategories: ProductImportNameCount[]
  /** Nombres distintos de proveedor del archivo con su número de filas. */
  fileSuppliers: ProductImportNameCount[]
  /** Categorías nuevas que se crearán al confirmar. */
  categoriesToCreate: number
  /** Filas que vincularán su producto con el proveedor. */
  supplierLinks: number
}

export interface ProductImportReport {
  created: number
  updated: number
  skipped: number
  failed: number
  categoriesCreated: number
  supplierLinks: number
  unitsIn: number
  inventoryValue: string
  potentialSale: string
  potentialProfit: string | null
  weightedMarginPercent: string | null
  lossRows: number
  stockMovements: number
  purchasesRegistered: number
  journalEntries: number
  durationMs: number | null
  taxDistribution: ProductImportTaxBucket[]
}

export interface ProductImportJob {
  id: string
  status: ProductImportStatus
  fileName: string
  totalRows: number
  processedRows: number
  failedRows: number
  createdBy: string | null
  createdByName: string | null
  createdAt: string
  confirmedAt: string | null
  finishedAt: string | null
  summary: ProductImportSummary | null
  documents: ProductImportDocument[]
  report: ProductImportReport | null
  error: string | null
}

export interface ProductImportResult {
  success: boolean
  message: string | null
  code: string | null
}

export interface ProductImportJobPayload extends ProductImportResult { job: ProductImportJob | null }
export interface ProductImportRowPage extends ProductImportResult { items: ProductImportRow[], total: number }
export interface ProductImportJobPage extends ProductImportResult { items: ProductImportJob[], total: number }

export interface ProductImportFile extends ProductImportResult {
  fileName: string | null
  mimeType: string | null
  contentBase64: string | null
}

export interface ProductImportProgress {
  jobId: string
  status: ProductImportStatus
  totalRows: number
  processedRows: number
  failedRows: number
}

export type ProductImportClearableField = ProductImportFieldKey | 'matchProductId' | 'categoryId' | 'supplierId' | 'documentKey' | 'adjustReason' | 'purchaseDestination'

export interface ProductImportRowInput extends Partial<ProductImportRowData> {
  rowNumber: number
  /** Texto original de una cantidad que no es un número entero. */
  quantityText?: string | null
}

/** Solo se aplican los campos enviados. */
export interface ProductImportRowPatch extends Partial<ProductImportRowData> {
  id: string
  action?: ProductImportAction
  stockMode?: ProductImportStockMode
  quantityMode?: ProductImportQuantityMode
  updateFields?: ProductImportField[]
  matchProductId?: string
  categoryId?: string
  createCategory?: boolean
  supplierId?: string
  linkSupplier?: boolean
  documentKey?: string
  /** Máx. 500 caracteres. Obligatorio para bajar existencias. */
  adjustReason?: string
  purchaseDestination?: ProductImportPurchaseDestination
  /** Campos que deben quedar vacíos (null). */
  clearFields?: ProductImportClearableField[]
}

export type ProductImportExistingDecision = 'ANY' | 'STOCK' | 'PRICE'
export interface ProductImportRowFilter {
  kind?: ProductImportRowKind | null
  state?: ProductImportRowState | null
  /** Forma de entrada evaluada de la fila. */
  stockMode?: ProductImportStockMode | null
  issueLevel?: ProductImportIssueLevel | null
  /** Preguntas pendientes sobre productos que ya existen: cantidad, precio o cualquiera. */
  existingDecision?: ProductImportExistingDecision | null
  /** Filas cuya categoría no existe y espera decisión. */
  unresolvedCategory?: boolean | null
  profitStatus?: ProductImportProfitStatus | null
  category?: string | null
  supplier?: string | null
  search?: string | null
}

export interface ProductImportBulkPatch {
  filter: ProductImportRowFilter
  /** Coincidencias dudosas con un solo candidato: usa ese producto del catálogo. */
  useSuggestedMatch?: boolean
  action?: ProductImportAction
  stockMode?: ProductImportStockMode
  quantityMode?: ProductImportQuantityMode
  updateFields?: ProductImportField[]
  categoryId?: string
  createCategory?: boolean
  supplierId?: string
  linkSupplier?: boolean
  documentKey?: string
  adjustReason?: string
  taxCode?: string
  purchaseTaxCode?: string
  costIncludesTax?: string
  purchaseDestination?: ProductImportPurchaseDestination
}

export interface ProductImportDocumentInput {
  key: string
  supplierId: string
  docKind: string
  docPrefix?: string | null
  docNumber: string
  issueDate: string
  dueDate?: string | null
}

/** Estados en los que el trabajo ya no cambia. */
export const PRODUCT_IMPORT_FINAL_STATUSES: readonly ProductImportStatus[] = ['COMPLETED', 'COMPLETED_WITH_ERRORS', 'CANCELLED', 'FAILED']
/** Estados en los que el borrador todavía acepta filas y decisiones. */
export const PRODUCT_IMPORT_DRAFT_STATUSES: readonly ProductImportStatus[] = ['PENDING', 'VALIDATING']
export const PRODUCT_IMPORT_BATCH_SIZE = 500
