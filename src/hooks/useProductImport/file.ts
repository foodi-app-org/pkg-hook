/**
 * Lectura del archivo de importación en el navegador. Sin React ni Apollo: funciones puras.
 * Todas las celdas se devuelven como texto; el servidor normaliza montos y decide.
 */
import * as XLSX from 'xlsx'

import type { ProductImportFieldKey, ProductImportRowInput } from './types'

export const PRODUCT_IMPORT_MAX_BYTES = 10 * 1024 * 1024
export const PRODUCT_IMPORT_MAX_ROWS = 20_000
export const PRODUCT_IMPORT_EXTENSIONS: readonly string[] = ['.xlsx', '.xls', '.csv']

export type ProductImportFileErrorCode = 'UNSUPPORTED_TYPE' | 'TOO_LARGE' | 'EMPTY' | 'NO_HEADERS' | 'NO_ROWS' | 'TOO_MANY_ROWS' | 'UNREADABLE'

const FILE_ERROR_MESSAGE: Readonly<Record<ProductImportFileErrorCode, string>> = {
  UNSUPPORTED_TYPE: 'Este tipo de archivo no se puede importar. Usa un archivo de Excel (.xlsx o .xls) o CSV.',
  TOO_LARGE: 'El archivo pesa más de 10 MB. Divídelo en archivos más pequeños.',
  EMPTY: 'El archivo está vacío.',
  NO_HEADERS: 'El archivo debe tener una fila con los nombres de las columnas (por ejemplo: Nombre, Precio, Cantidad).',
  NO_ROWS: 'El archivo solo tiene los nombres de las columnas. Agrega al menos un producto.',
  TOO_MANY_ROWS: 'El archivo tiene más de 20.000 productos. Divídelo en varios archivos.',
  UNREADABLE: 'No pudimos leer el archivo. Puede estar dañado o protegido con contraseña: ábrelo en Excel, guárdalo de nuevo y vuelve a cargarlo.'
}

/**
 * Error de archivo de importación con código.
 */
export class ProductImportFileError extends Error {
  readonly code: ProductImportFileErrorCode
  /**
   * Crea el error.
   * @param code Código del error.
   * @param message Mensaje; por defecto, el del código.
   */
  constructor(code: ProductImportFileErrorCode, message: string = FILE_ERROR_MESSAGE[code]) {
    super(message)
    this.name = 'ProductImportFileError'
    this.code = code
  }
}

/** Lo que cambia entre importaciones (productos, proveedores): qué columnas se reconocen, el tope de filas y los textos. */
export interface ImportFileProfile {
  /** Cuántos encabezados de la fila corresponden a un campo del sistema. */
  recognizedHeaders: (row: readonly string[]) => number
  maxRows: number
  messages: Partial<Record<ProductImportFileErrorCode, string>>
  /** Fila de ejemplo de una plantilla: se descarta con aviso. */
  isExample?: (row: readonly string[]) => boolean
}

/** Lo mínimo de `File` que se necesita; permite probar sin navegador. */
export interface ProductImportFileSource {
  name: string
  size: number
  type?: string
  arrayBuffer: () => Promise<ArrayBuffer>
}

export interface ParsedProductImportFile {
  fileName: string
  headers: string[]
  /** Filas de datos (sin la de encabezados ni las vacías), todas con el mismo ancho que `headers`. */
  rows: string[][]
  /** Número de fila real en el archivo (base 1) de cada elemento de `rows`. */
  rowNumbers: number[]
  /** Hoja leída; null en CSV. */
  sheetName: string | null
  warnings: string[]
}

const SEPARATORS = [',', ';', '\t', '|'] as const
const SCIENTIFIC = /^-?\d(?:[.,]\d+)?e\+?\d+$/i
const NUMERIC_ONLY = /^[\d.,\s$%-]+$/

const extensionOf = (name: string): string => {
  const dot = name.lastIndexOf('.')
  return dot < 0 ? '' : name.slice(dot).toLowerCase()
}

const startsWith = (bytes: Uint8Array, signature: readonly number[]): boolean => signature.every((byte, index) => bytes[index] === byte)

// UTF-8 (con o sin BOM) o UTF-16 con BOM; si hay bytes inválidos se asume Windows-1252 (Excel en español).
export const decodeProductImportText = (bytes: Uint8Array): { text: string, encoding: 'utf-8' | 'utf-16' | 'windows-1252' } => {
  if (startsWith(bytes, [0xFF, 0xFE])) {return { text: new TextDecoder('utf-16le').decode(bytes.subarray(2)), encoding: 'utf-16' }}
  if (startsWith(bytes, [0xFE, 0xFF])) {return { text: new TextDecoder('utf-16be').decode(bytes.subarray(2)), encoding: 'utf-16' }}
  const body = startsWith(bytes, [0xEF, 0xBB, 0xBF]) ? bytes.subarray(3) : bytes
  try {
    return { text: new TextDecoder('utf-8', { fatal: true }).decode(body), encoding: 'utf-8' }
  } catch {
    return { text: new TextDecoder('windows-1252').decode(body), encoding: 'windows-1252' }
  }
}

// Un archivo con extensión de Excel que no es un libro solo sirve si es texto en columnas; si no, está dañado
// (o es una página web guardada como .xls, que Excel sí abre y permite volver a guardar).
// eslint-disable-next-line no-control-regex
const CONTROL_CHARS = /[\u0000-\u0008\u000E-\u001F]/
const isDelimitedText = (text: string): boolean =>
  !CONTROL_CHARS.test(text) && !/^\s*</.test(text) && SEPARATORS.some(separator => countOutsideQuotes(text.split(/\r\n|\n|\r/).find(line => line.trim() !== '') ?? '', separator) > 0)

const countOutsideQuotes = (line: string, separator: string): number => {
  let count = 0
  let quoted = false
  for (const char of line) {
    if (char === '"') {quoted = !quoted} else if (!quoted && char === separator) {count += 1}
  }
  return count
}

// El separador es el que aparece en el encabezado y se repite igual en más filas. Encima puede haber títulos.
export const detectCsvSeparator = (text: string, profile: ImportFileProfile = PRODUCT_FILE_PROFILE): string => {
  const lines = text.split(/\r\n|\n|\r/).filter(line => line.trim() !== '').slice(0, HEADER_SEARCH_ROWS)
  const named = lines.findIndex(line => SEPARATORS.some(separator => looksLikeHeader(parseCsvText(line, separator)[0] ?? [], profile)))
  const start = named >= 0 ? named : Math.max(0, lines.findIndex(line => SEPARATORS.some(separator => countOutsideQuotes(line, separator) > 0)))
  lines.splice(0, start)
  const header = lines[0]
  if (header === undefined) {return ','}
  let best: { separator: string, consistent: number, count: number } | null = null
  for (const separator of SEPARATORS) {
    const count = countOutsideQuotes(header, separator)
    if (count === 0) {continue}
    const consistent = lines.filter(line => countOutsideQuotes(line, separator) === count).length
    if (!best || consistent > best.consistent || (consistent === best.consistent && count > best.count)) {best = { separator, consistent, count }}
  }
  return best?.separator ?? ','
}

// CSV con comillas dobles, comillas escapadas ("") y saltos de línea dentro de una celda.
export const parseCsvText = (text: string, separator: string): string[][] => {
  const table: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false
  const pushCell = () => { row.push(cell); cell = '' }
  const pushRow = () => { pushCell(); table.push(row); row = [] }
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index]
    if (quoted) {
      if (char !== '"') {cell += char} else if (text[index + 1] === '"') { cell += '"'; index += 1 } else {quoted = false}
    } else if (char === '"' && cell === '') {
      quoted = true
    } else if (char === separator) {
      pushCell()
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && text[index + 1] === '\n') {index += 1}
      pushRow()
    } else {
      cell += char
    }
  }
  if (cell !== '' || row.length > 0) {pushRow()}
  return table
}

// Número sin notación científica ni separadores: «7501234567890123», «1500.67».
const plainNumber = (value: number): string => {
  if (!Number.isFinite(value)) {return ''}
  if (Number.isInteger(value)) {return Math.abs(value) < 1e21 ? String(value) : value.toLocaleString('en-US', { useGrouping: false })}
  const text = String(Number(value.toFixed(10)))
  return /e/i.test(text) ? value.toFixed(10).replace(/\.?0+$/, '') : text
}

const sheetCellText = (cell: XLSX.CellObject | undefined): string => {
  if (!cell || cell.v === undefined || cell.v === null || cell.t === 'z' || cell.t === 'e') {return ''}
  const formatted = typeof cell.w === 'string' ? cell.w.trim() : ''
  if (cell.t === 'n' && typeof cell.v === 'number') {
    // Formato «0000000000000»: el texto visible conserva los ceros iniciales del código.
    if (/^\d+$/.test(formatted) && Number(formatted) === cell.v) {return formatted}
    if (formatted && typeof cell.z === 'string' && XLSX.SSF.is_date(cell.z)) {return formatted}
    return plainNumber(cell.v)
  }
  if (cell.t === 'd') {return formatted || (cell.v instanceof Date ? cell.v.toISOString().slice(0, 10) : String(cell.v))}
  if (cell.t === 'b') {return cell.v ? 'TRUE' : 'FALSE'}
  return String(cell.v).trim()
}

const TEMPLATE_HELP_SHEETS: readonly string[] = ['Opciones', 'Instrucciones']

/** Holgura de sobra para filas en blanco y títulos: el máximo de productos se comprueba después, con las filas llenas. */
const MAX_SHEET_ROWS = PRODUCT_IMPORT_MAX_ROWS * 5
const MAX_SHEET_COLUMNS = 500
/**
 * Rango con datos de verdad: algunos programas declaran la hoja entera (17.000 millones de celdas) con dos filas escritas.
 * @param sheet Hoja leída del archivo.
 * @returns {XLSX.Range} Rango de celdas con contenido.
 */
const usedRange = (sheet: XLSX.WorkSheet): XLSX.Range => {
  const range: XLSX.Range = { s: { r: Infinity, c: Infinity }, e: { r: 0, c: 0 } }
  for (const key of Object.keys(sheet)) {
    if (key.startsWith('!')) {continue}
    const { r, c } = XLSX.utils.decode_cell(key)
    range.s.r = Math.min(range.s.r, r); range.s.c = Math.min(range.s.c, c); range.e.r = Math.max(range.e.r, r); range.e.c = Math.max(range.e.c, Math.min(c, MAX_SHEET_COLUMNS))
  }
  return Number.isFinite(range.s.r) ? range : { s: { r: 0, c: 0 }, e: { r: 0, c: 0 } }
}

const readWorkbook = (bytes: Uint8Array): { table: string[][], sheetName: string, warnings: string[] } => {
  let workbook: XLSX.WorkBook
  try {
    // Un tope de filas al leer: una hoja que se expande de más no puede congelar el navegador. El límite exacto se avisa después.
    workbook = XLSX.read(bytes, { type: 'array', cellText: true, cellNF: true, cellDates: false, sheetRows: MAX_SHEET_ROWS })
  } catch {
    throw new ProductImportFileError('UNREADABLE')
  }
  const withData = workbook.SheetNames.filter(name => Boolean(workbook.Sheets[name]?.['!ref']))
  const sheetName = withData[0]
  if (sheetName === undefined) {throw new ProductImportFileError('EMPTY')}
  const sheet = workbook.Sheets[sheetName]
  const range = usedRange(sheet)
  const table: string[][] = []
  for (let r = 0; r <= range.e.r; r += 1) {
    const row: string[] = []
    if (r >= range.s.r) {
      for (let c = 0; c <= range.e.c; c += 1) {
        row.push(c < range.s.c ? '' : sheetCellText(sheet[XLSX.utils.encode_cell({ r, c })] as XLSX.CellObject | undefined))
      }
    }
    table.push(row)
  }
  // «Opciones» e «Instrucciones» son las hojas de ayuda de la plantilla oficial: no hay nada que advertir.
  const extra = withData.slice(1).filter(name => !TEMPLATE_HELP_SHEETS.includes(name))
  const warnings = extra.length > 0 ? [`El archivo tiene ${withData.length} hojas con datos. Solo se importa la primera: «${sheetName}».`] : []
  return { table, sheetName, warnings }
}

// Fila de ejemplo de la plantilla oficial (versiones anteriores la traían en la hoja de productos): no es un producto.
const isTemplateExample = (row: readonly string[]): boolean => row.includes('Gaseosa cola 400 ml') && row.some(cell => /^0?7701234567890$/.test(cell))
const lastFilled = (row: readonly string[]): number => {
  for (let index = row.length - 1; index >= 0; index -= 1) {
    if (row[index] !== '') {return index}
  }
  return -1
}

// Muchos inventarios traen el nombre del negocio o la fecha encima: el encabezado es la primera fila con dos o más
// columnas reconocidas. Si ninguna lo es, se conserva la primera fila con datos.
const HEADER_SEARCH_ROWS = 20
const PRODUCT_FILE_PROFILE: ImportFileProfile = {
  recognizedHeaders: row => suggestColumnMapping(row).mapping.filter(field => field !== null).length, maxRows: PRODUCT_IMPORT_MAX_ROWS, messages: {}, isExample: isTemplateExample
}
const looksLikeHeader = (row: readonly string[], profile: ImportFileProfile): boolean => profile.recognizedHeaders(row) >= 2
const findHeaderRow = (table: readonly string[][], firstRow: number, profile: ImportFileProfile): number => {
  const found = table.slice(firstRow, firstRow + HEADER_SEARCH_ROWS).findIndex(row => looksLikeHeader(row, profile))
  return found < 0 ? firstRow : firstRow + found
}

/**
 * Lee un archivo .xlsx, .xls o .csv y devuelve encabezados y filas como texto.
 * @param file Archivo elegido por el usuario.
 * @param profile Qué se importa; por defecto, productos.
 * @returns Encabezados, filas con su número real y advertencias de lectura.
 * @throws {ProductImportFileError} Tipo no admitido, tamaño, archivo vacío, sin encabezados, sin filas o más de 20.000.
 */
export const parseProductImportFile = async (file: ProductImportFileSource, profile: ImportFileProfile = PRODUCT_FILE_PROFILE): Promise<ParsedProductImportFile> => {
  const failure = (code: ProductImportFileErrorCode) => new ProductImportFileError(code, profile.messages[code])
  const extension = extensionOf(file.name)
  if (!PRODUCT_IMPORT_EXTENSIONS.includes(extension)) {throw failure('UNSUPPORTED_TYPE')}
  if (file.size > PRODUCT_IMPORT_MAX_BYTES) {throw failure('TOO_LARGE')}
  if (file.size === 0) {throw failure('EMPTY')}

  let bytes: Uint8Array
  try {
    bytes = new Uint8Array(await file.arrayBuffer())
  } catch {
    throw failure('UNREADABLE')
  }
  if (bytes.length === 0) {throw failure('EMPTY')}
  if (bytes.length > PRODUCT_IMPORT_MAX_BYTES) {throw failure('TOO_LARGE')}

  const warnings: string[] = []
  let table: string[][]
  let sheetName: string | null = null
  // El contenido manda sobre la extensión: un .csv renombrado a .xlsx se lee como texto para no perder ceros iniciales.
  const isWorkbook = startsWith(bytes, [0x50, 0x4B]) || startsWith(bytes, [0xD0, 0xCF, 0x11, 0xE0])
  if (isWorkbook) {
    const read = readWorkbook(bytes)
    table = read.table
    sheetName = read.sheetName
    warnings.push(...read.warnings)
  } else {
    const { text, encoding } = decodeProductImportText(bytes)
    if (text.includes('\u0000')) {throw failure(extension === '.csv' ? 'UNSUPPORTED_TYPE' : 'UNREADABLE')}
    if (extension !== '.csv' && !isDelimitedText(text)) {throw failure('UNREADABLE')}
    if (encoding === 'windows-1252') {warnings.push('El archivo no está guardado en UTF-8. Se leyó con la codificación de Excel para Windows; revisa que las tildes y la ñ se vean bien.')}
    if (extension !== '.csv') {warnings.push('El archivo tiene extensión de Excel pero su contenido es texto separado por delimitadores. Se leyó como CSV.')}
    table = parseCsvText(text, detectCsvSeparator(text, profile)).map(row => row.map(cell => cell.trim()))
  }

  const firstRow = table.findIndex(row => lastFilled(row) >= 0)
  if (firstRow < 0) {throw failure('EMPTY')}
  const headerIndex = findHeaderRow(table, firstRow, profile)
  if (headerIndex > firstRow) {warnings.push(`Los nombres de las columnas están en la fila ${headerIndex + 1}. Lo que hay encima no se importa.`)}
  const headerRow = table[headerIndex]
  const named = headerRow.filter(cell => cell !== '')
  if (named.every(cell => NUMERIC_ONLY.test(cell))) {throw failure('NO_HEADERS')}

  const rows: string[][] = []
  const rowNumbers: number[] = []
  let width = lastFilled(headerRow) + 1
  let exampleRow: number | null = null
  for (let index = headerIndex + 1; index < table.length; index += 1) {
    const filled = lastFilled(table[index]) + 1
    if (filled === 0) {continue}
    if (profile.isExample?.(table[index])) { exampleRow = index + 1; continue }
    width = Math.max(width, filled)
    rows.push(table[index])
    rowNumbers.push(index + 1)
    if (rows.length > profile.maxRows) {throw failure('TOO_MANY_ROWS')}
  }
  if (rows.length === 0) {throw failure('NO_ROWS')}
  if (exampleRow !== null) {warnings.push(`La fila ${exampleRow} es el ejemplo de la plantilla y no se importará.`)}

  const headers = Array.from({ length: width }, (_, index) => headerRow[index] || `Columna ${index + 1}`)
  const unnamed = headers.filter((_, index) => !headerRow[index]).length
  if (unnamed > 0) {warnings.push(unnamed === 1 ? 'Hay una columna con datos y sin nombre. No se importará a menos que la asocies.' : `Hay ${unnamed} columnas con datos y sin nombre. No se importarán a menos que las asocies.`)}
  const repeated = headers.filter((header, index) => headers.findIndex(other => normalizeHeader(other) === normalizeHeader(header)) !== index)
  if (repeated.length > 0) {warnings.push(`Hay columnas con el mismo nombre: ${[...new Set(repeated)].join(', ')}. Revisa a qué campo va cada una.`)}
  const normalized = rows.map(row => Array.from({ length: width }, (_, index) => row[index] ?? ''))
  if (normalized.some(row => row.some(cell => SCIENTIFIC.test(cell)))) {
    warnings.push('Hay números guardados en formato científico (por ejemplo 7,5E+12). Si son códigos de barras, cambia esa columna a texto en tu archivo y vuelve a cargarlo.')
  }
  return { fileName: file.name, headers, rows: normalized, rowNumbers, sheetName, warnings }
}

/* ------------------------------------------------------------------ Asociación de columnas */

export interface ProductImportFieldDefinition {
  key: ProductImportFieldKey
  label: string
  required: boolean
}

/** Campos del sistema, en el orden en que se ofrecen al usuario. */
export const PRODUCT_IMPORT_FIELDS: readonly ProductImportFieldDefinition[] = [
  { key: 'name', label: 'Nombre', required: true },
  { key: 'barcode', label: 'Código de barras', required: false },
  { key: 'sku', label: 'Código interno (SKU)', required: false },
  { key: 'category', label: 'Categoría', required: false },
  { key: 'salePrice', label: 'Precio de venta', required: false },
  { key: 'unitCost', label: 'Costo', required: false },
  { key: 'quantity', label: 'Cantidad', required: false },
  { key: 'supplier', label: 'Proveedor', required: false },
  { key: 'supplierSku', label: 'Referencia del proveedor', required: false },
  { key: 'taxCode', label: 'Impuesto de venta', required: false },
  { key: 'purchaseTaxCode', label: 'IVA de compra', required: false },
  { key: 'costIncludesTax', label: 'Costo incluye IVA', required: false },
  { key: 'supplyType', label: 'Preparado o comprado', required: false }
]

// Sin tildes ni mayúsculas; guiones, puntos y símbolos como espacio: «PRECIO_AL_PUBLICO» → «precio al publico».
export const normalizeHeader = (header: string): string =>
  header.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()

/** Sinónimos ya normalizados, del más al menos específico: el primero que aparezca gana el campo. */
const FIELD_SYNONYMS: Readonly<Record<ProductImportFieldKey, readonly string[]>> = {
  name: ['nombre', 'nombre del producto', 'nombre producto', 'producto', 'articulo', 'item', 'nombre articulo', 'nombre del articulo', 'name', 'product', 'descripcion', 'descripcion producto', 'descripcion del producto', 'description', 'detalle'],
  barcode: ['codigo de barras', 'codigo barras', 'codigo de barra', 'codigo barra', 'cod barras', 'cod de barras', 'cod barra', 'ean', 'ean13', 'ean 13', 'upc', 'barcode', 'bar code', 'referencia', 'ref'],
  // «Código interno (SKU)» es el encabezado de la plantilla oficial (import-template.ts del servidor); «Referencia (SKU)», el de versiones anteriores.
  sku: ['codigo interno sku', 'referencia sku', 'sku', 'codigo', 'codigo interno', 'cod interno', 'codigo producto', 'cod producto', 'codigo del producto', 'cod', 'code', 'plu'],
  category: ['categoria', 'categoria del producto', 'categoria producto', 'category', 'linea', 'familia', 'grupo', 'departamento'],
  salePrice: ['precio de venta', 'precio venta', 'precio', 'pvp', 'precio al publico', 'precio publico', 'valor de venta', 'valor venta', 'precio de venta unitario', 'precio venta unitario', 'precio vta', 'vr venta', 'vlr venta', 'precio und', 'precio unidad', 'precio unitario', 'sale price', 'price'],
  unitCost: ['costo', 'costo unitario', 'valor de compra', 'valor compra', 'precio de compra', 'precio compra', 'costo de compra', 'costo und', 'costo unidad', 'costo unit', 'costo uni', 'costo x und', 'costo x unidad', 'costo por unidad', 'vr costo', 'vlr costo', 'valor costo', 'ultimo costo', 'coste', 'cost', 'unit cost'],
  quantity: ['cantidad', 'stock', 'existencias', 'existencia', 'inventario', 'unidades', 'cant', 'cant und', 'stock actual', 'existencia actual', 'cantidad disponible', 'qty', 'quantity'],
  supplier: ['proveedor', 'nombre proveedor', 'nombre del proveedor', 'supplier', 'vendor'],
  supplierSku: ['referencia proveedor', 'referencia del proveedor', 'ref proveedor', 'codigo proveedor', 'codigo del proveedor', 'sku proveedor', 'supplier sku'],
  // La plantilla anterior trae «IMPUESTO (%)» (porcentaje informativo) y «CATEGORÍA IMPUESTO» (código): gana el código.
  taxCode: ['categoria impuesto', 'categoria de impuesto', 'codigo impuesto', 'codigo de impuesto', 'tipo de impuesto', 'impuesto', 'impuesto de venta', 'iva', 'tax', 'tax code'],
  // Solo encabezados explícitos de compra: «IVA» a secas sigue siendo el impuesto de venta (nunca se deriva uno del otro).
  purchaseTaxCode: ['iva de compra', 'iva compra', 'impuesto de compra', 'impuesto compra', 'tarifa de compra', 'purchase tax'],
  costIncludesTax: ['costo incluye iva', 'costo con iva', 'costo iva incluido', 'incluye iva', 'cost includes tax'],
  // «Tipo» a secas no: en otros sistemas nombra la clase del producto (bebida, aseo…).
  supplyType: ['preparado o comprado', 'comprado o preparado', 'tipo de abastecimiento']
}

/** Campo del sistema por columna del archivo (mismo índice que `headers`); null = «No importar». */
export type ProductImportColumnMapping = Array<ProductImportFieldKey | null>

export interface ProductImportMappingSuggestion {
  mapping: ProductImportColumnMapping
  /** Índices de columnas que no se reconocieron. */
  unknownColumns: number[]
  /** Campos del sistema que ninguna columna cubre. */
  missingFields: ProductImportFieldKey[]
}

export const missingProductImportFields = (mapping: ProductImportColumnMapping): ProductImportFieldKey[] =>
  PRODUCT_IMPORT_FIELDS.map(field => field.key).filter(key => !mapping.includes(key))

/**
 * Asocia cada encabezado con un campo por sus sinónimos (ya normalizados). Un campo se asigna a una sola columna.
 * @param headers Encabezados del archivo.
 * @param keys Campos, en el orden en que eligen columna.
 * @param synonyms Sinónimos por campo, del más al menos específico.
 * @returns Campo por columna; null = no reconocida.
 */
export const mapImportColumns = <Key extends string>(headers: readonly string[], keys: readonly Key[], synonyms: Readonly<Record<Key, readonly string[]>>): Array<Key | null> => {
  const normalized = headers.map(normalizeHeader)
  const mapping: Array<Key | null> = headers.map(() => null)
  for (const key of keys) {
    for (const synonym of synonyms[key]) {
      const column = normalized.findIndex((header, index) => header === synonym && mapping[index] === null)
      if (column >= 0) { mapping[column] = key; break }
    }
  }
  return mapping
}

/**
 * Propone a qué campo del sistema corresponde cada columna. Un campo se asigna a una sola columna.
 * @param headers Encabezados del archivo.
 * @returns Asociación sugerida, columnas desconocidas y campos sin asociar.
 */
export const suggestColumnMapping = (headers: readonly string[]): ProductImportMappingSuggestion => {
  const mapping = mapImportColumns(headers, PRODUCT_IMPORT_FIELDS.map(field => field.key), FIELD_SYNONYMS)
  return {
    mapping,
    unknownColumns: mapping.flatMap((field, index) => field === null ? [index] : []),
    missingFields: missingProductImportFields(mapping)
  }
}

/* ------------------------------------------------------------------ Filas para el servidor */

// Entero o null. «5», «5,0» y «5.00» valen 5; cualquier otra cosa no es una cantidad.
export const parseImportQuantity = (value: string): number | null => {
  const compact = value.replace(/\s/g, '')
  const match = /^([+-]?\d+)(?:[.,]0+)?$/.exec(compact)
  if (!match) {return null}
  const quantity = Number.parseInt(match[1], 10)
  return Math.abs(quantity) <= 2_147_483_647 ? quantity : null
}

const quantityColumn = (mapping: ProductImportColumnMapping): number => mapping.indexOf('quantity')

// Filas (número real) cuya cantidad tiene texto que no es un entero: quedan con error hasta corregirlas.
export const invalidQuantityRows = (parsed: Pick<ParsedProductImportFile, 'rows' | 'rowNumbers'>, mapping: ProductImportColumnMapping): number[] => {
  const column = quantityColumn(mapping)
  if (column < 0) {return []}
  return parsed.rows.flatMap((row, index) => {
    const value = (row[column] ?? '').trim()
    return value !== '' && parseImportQuantity(value) === null ? [parsed.rowNumbers[index]] : []
  })
}

/**
 * Convierte las filas leídas en la entrada del servidor. No interpreta montos: solo recorta espacios.
 * Las filas sin ningún dato en las columnas asociadas se omiten.
 * @param parsed Resultado de `parseProductImportFile`.
 * @param mapping Campo del sistema por columna.
 * @returns Filas con `rowNumber` igual a la fila real del archivo.
 */
export const buildImportRows = (parsed: Pick<ParsedProductImportFile, 'rows' | 'rowNumbers'>, mapping: ProductImportColumnMapping): ProductImportRowInput[] => {
  const result: ProductImportRowInput[] = []
  parsed.rows.forEach((cells, index) => {
    const row: ProductImportRowInput = { rowNumber: parsed.rowNumbers[index] ?? index + 2 }
    let filled = false
    mapping.forEach((field, column) => {
      if (field === null) {return}
      const value = (cells[column] ?? '').trim()
      if (value !== '') {filled = true}
      // Dos columnas hacia el mismo campo: se conserva el primer valor con contenido.
      if (row[field] !== undefined && row[field] !== null) {return}
      if (field === 'quantity') {
        row.quantity = value === '' ? null : parseImportQuantity(value)
        // El servidor marca la fila con el texto original; si se perdiera, entraría sin existencias.
        if (value !== '' && row.quantity === null) {row.quantityText = value}
      } else {row[field] = value === '' ? null : value}
    })
    if (filled) {result.push(row)}
  })
  return result
}

const fnv1a = (text: string, seed: number): string => {
  let hash = seed
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index)
    hash = Math.imul(hash, 0x01000193)
  }
  return (hash >>> 0).toString(16).padStart(8, '0')
}

 // Clave idempotente estable: el mismo archivo con la misma asociación de columnas produce la misma clave,
 // así un reintento o una recarga reanudan el mismo borrador en lugar de crear otro.
export const productImportKey = (parsed: Pick<ParsedProductImportFile, 'fileName' | 'headers' | 'rows'>, mapping: ReadonlyArray<string | null>, prefix = 'pimp'): string => {
  const content = [parsed.fileName, parsed.headers.join('\u001f'), mapping.map(field => field ?? '').join('\u001f'), ...parsed.rows.map(row => row.join('\u001f'))].join('\u001e')
  return `${prefix}-${fnv1a(content, 0x811C9DC5)}${fnv1a(content, 0x01234567)}-${parsed.rows.length}`
}
