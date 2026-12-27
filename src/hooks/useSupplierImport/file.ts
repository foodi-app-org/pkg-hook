/** Lectura del archivo de proveedores en el navegador: mismas reglas de Excel y CSV que productos, con sus propias columnas. */
import {
  type ImportFileProfile, mapImportColumns, type ParsedProductImportFile, normalizeHeader, parseProductImportFile, PRODUCT_IMPORT_EXTENSIONS, productImportKey, type ProductImportFileSource
} from '../useProductImport/file'

import type { SupplierImportFieldKey, SupplierImportRowInput } from './types'

export const SUPPLIER_IMPORT_MAX_ROWS = 5000
export const SUPPLIER_IMPORT_EXTENSIONS = PRODUCT_IMPORT_EXTENSIONS

export interface SupplierImportFieldDefinition { key: SupplierImportFieldKey, label: string, required: boolean }

/** Campos del sistema, en el orden en que se ofrecen al usuario. */
export const SUPPLIER_IMPORT_FIELDS: readonly SupplierImportFieldDefinition[] = [
  { key: 'docType', label: 'Tipo de documento', required: false },
  { key: 'docNumber', label: 'Número de documento', required: true },
  { key: 'dv', label: 'Dígito de verificación', required: false },
  { key: 'name', label: 'Nombre o razón social', required: true },
  { key: 'tradeName', label: 'Nombre comercial', required: false },
  { key: 'kind', label: 'Tipo de persona', required: false },
  { key: 'contactName', label: 'Contacto', required: false },
  { key: 'phone', label: 'Teléfono', required: false },
  { key: 'email', label: 'Correo', required: false },
  { key: 'address', label: 'Dirección', required: false },
  { key: 'municipality', label: 'Municipio', required: false },
  { key: 'department', label: 'Departamento', required: false },
  { key: 'paymentTermDays', label: 'Plazo de pago (días)', required: false },
  { key: 'vatResponsible', label: 'Responsable de IVA', required: false },
  { key: 'incResponsible', label: 'Responsable de INC', required: false },
  { key: 'largeTaxpayer', label: 'Gran contribuyente', required: false },
  { key: 'selfWithholder', label: 'Autorretenedor', required: false },
  { key: 'simpleRegime', label: 'Régimen SIMPLE', required: false },
  { key: 'invoicingObligation', label: 'Obligado a facturar', required: false },
  { key: 'notes', label: 'Notas', required: false }
]

/** Sinónimos ya normalizados, del más al menos específico. El primero de cada campo es el encabezado de la plantilla oficial. */
const FIELD_SYNONYMS: Readonly<Record<SupplierImportFieldKey, readonly string[]>> = {
  docType: ['tipo de documento', 'tipo documento', 'tipo doc', 'tipo identificacion', 'tipo de identificacion', 'tipo id', 'document type'],
  docNumber: ['numero de documento', 'numero documento', 'documento', 'nit', 'nit o cedula', 'nit cedula', 'nit cc', 'nit o cc', 'cc nit', 'cedula o nit', 'cedula nit', 'identificacion', 'numero de identificacion', 'numero identificacion', 'no identificacion', 'no documento', 'num documento', 'nro documento', 'cedula', 'cc', 'rut', 'id tercero', 'tax id'],
  dv: ['digito de verificacion', 'digito verificacion', 'dv', 'd v', 'dig verificacion'],
  name: ['nombre o razon social', 'razon social', 'nombre razon social', 'razon social o nombre', 'nombre del proveedor', 'nombre proveedor', 'proveedor', 'nombre', 'nombre completo', 'nombres', 'primer nombre', 'nombre tercero', 'tercero', 'empresa', 'name', 'supplier', 'vendor'],
  tradeName: ['nombre comercial', 'establecimiento', 'nombre del establecimiento', 'marca', 'alias', 'trade name'],
  kind: ['tipo de persona', 'tipo persona', 'persona', 'naturaleza', 'clase de persona'],
  contactName: ['contacto', 'nombre de contacto', 'nombre contacto', 'persona de contacto', 'persona contacto', 'contact'],
  phone: ['telefono', 'celular', 'telefono celular', 'telefono 1', 'tel', 'cel', 'movil', 'numero de telefono', 'telefono contacto', 'telefono de contacto', 'whatsapp', 'phone'],
  email: ['correo', 'correo electronico', 'email', 'e mail', 'mail', 'correo contacto', 'correo facturacion'],
  address: ['direccion', 'direccion principal', 'direccion fiscal', 'domicilio', 'address'],
  municipality: ['municipio', 'ciudad', 'ciudad municipio', 'municipio ciudad', 'codigo municipio', 'cod municipio', 'divipola', 'poblacion', 'city'],
  department: ['departamento', 'depto', 'dpto', 'dep', 'region', 'state'],
  paymentTermDays: ['plazo de pago dias', 'plazo de pago', 'plazo dias', 'plazo', 'dias de credito', 'dias credito', 'credito dias', 'condiciones de pago', 'condicion de pago', 'dias de plazo', 'payment terms'],
  vatResponsible: ['responsable de iva', 'responsable iva', 'cobra iva'],
  incResponsible: ['responsable de inc', 'responsable inc', 'inc', 'impuesto al consumo'],
  largeTaxpayer: ['gran contribuyente', 'grandes contribuyentes'],
  selfWithholder: ['autorretenedor', 'autoretenedor', 'auto retenedor'],
  simpleRegime: ['regimen simple', 'simple', 'regimen simple de tributacion', 'rst'],
  invoicingObligation: ['obligado a facturar', 'obligado facturar', 'factura electronica', 'facturador electronico'],
  notes: ['notas', 'nota', 'observaciones', 'observacion', 'comentarios', 'comentario', 'notes']
}

export type SupplierImportColumnMapping = Array<SupplierImportFieldKey | null>

/** Datos que muchos sistemas reparten en varias columnas (razón social o nombre, teléfono o celular). */
export const SUPPLIER_IMPORT_SHARED_FIELDS: readonly SupplierImportFieldKey[] = ['name', 'phone']
/** Partes de un nombre: se unen en orden. Las demás columnas del mismo dato son un respaldo de la primera. */
const NAME_PART = /^(?:nombres?|(?:primer|segundo) nombre|apellidos?|(?:primer|segundo) apellido)$/

/**
 * Propone a qué campo del sistema corresponde cada columna.
 * @param headers Encabezados del archivo.
 * @returns Campo por columna; null = «No importar».
 */
export const suggestSupplierColumns = (headers: readonly string[]): SupplierImportColumnMapping => {
  const mapping = mapImportColumns(headers, SUPPLIER_IMPORT_FIELDS.map(field => field.key), FIELD_SYNONYMS)
  const names = headers.map(normalizeHeader)
  return mapping.map((field, column) => {
    const header = names[column]
    // Un encabezado repetido es otra cosa (el segundo «Nombre» suele ser el contacto): lo decide la persona.
    if (field !== null || names.indexOf(header) !== column) {return field}
    if (mapping.includes('name') && (NAME_PART.test(header) || FIELD_SYNONYMS.name.includes(header))) {return 'name'}
    return mapping.includes('phone') && FIELD_SYNONYMS.phone.includes(header) ? 'phone' : null
  })
}

const PROFILE: ImportFileProfile = {
  recognizedHeaders: row => suggestSupplierColumns(row).filter(field => field !== null).length,
  maxRows: SUPPLIER_IMPORT_MAX_ROWS,
  messages: {
    NO_HEADERS: 'El archivo debe tener una fila con los nombres de las columnas (por ejemplo: NIT, Razón social, Teléfono).',
    NO_ROWS: 'El archivo solo tiene los nombres de las columnas. Agrega al menos un proveedor.',
    TOO_MANY_ROWS: 'El archivo tiene más de 5.000 proveedores. Divídelo en varios archivos.'
  }
}

// Avisos de la lectura que hablan de códigos de barras: aquí el documento es lo que se daña.
const forSuppliers = (warning: string): string => warning.startsWith('Hay números guardados en formato científico')
  ? 'Hay números guardados en formato científico (por ejemplo 9,0E+08). Cambia esa columna a texto en tu archivo y vuelve a cargarlo.'
  : warning

/**
 * Lee un archivo .xlsx, .xls o .csv de proveedores.
 * @param file Archivo elegido por el usuario.
 * @returns Encabezados, filas con su número real y advertencias de lectura.
 */
export const parseSupplierImportFile = async (file: ProductImportFileSource): Promise<ParsedProductImportFile> => {
  const parsed = await parseProductImportFile(file, PROFILE)
  return { ...parsed, warnings: parsed.warnings.map(forSuppliers) }
}

/**
 * Convierte las filas leídas en la entrada del servidor: solo recorta espacios, el servidor interpreta.
 * Nombres y apellidos en columnas separadas se unen; otra columna del mismo dato solo cubre a la primera si está vacía.
 * @param parsed Resultado de `parseSupplierImportFile`.
 * @param mapping Campo del sistema por columna.
 * @returns Filas con `rowNumber` igual a la fila real del archivo; las que no traen dato en ninguna columna asociada se omiten.
 */
export const buildSupplierImportRows = (parsed: Pick<ParsedProductImportFile, 'headers' | 'rows' | 'rowNumbers'>, mapping: SupplierImportColumnMapping): SupplierImportRowInput[] =>
  parsed.rows.flatMap((cells, index) => {
    const row: SupplierImportRowInput = { rowNumber: parsed.rowNumbers[index] }
    const base: { header: string, value: string } = { header: '', value: '' }
    const parts = new Map<string, string>()
    mapping.forEach((field, column) => {
      const value = (cells[column] ?? '').trim()
      if (field === null || value === '') {return}
      if (field !== 'name') { row[field] ??= value; return }
      const header = normalizeHeader(parsed.headers[column])
      if (NAME_PART.test(header)) {if (!parts.has(header)) {parts.set(header, value)}} else if (base.value === '') {Object.assign(base, { header, value })}
    })
    // Al nombre de una persona se le agregan sus apellidos; a una razón social, no.
    const added = [...parts].filter(([header, value]) => base.value === '' || (header.includes('apellido') && !/razon|empresa/.test(base.header) && !base.value.includes(value)))
    const name = [base.value, ...added.map(([, value]) => value)].filter(Boolean).join(' ')
    if (name !== '') {row.name = name}
    return Object.keys(row).length > 1 ? [row] : []
  })

/**
 * Clave estable: el mismo archivo con la misma asociación reanuda el mismo borrador.
 * @param parsed Archivo leído.
 * @param mapping Campo del sistema por columna.
 * @returns Clave de idempotencia del trabajo.
 */
export const supplierImportKey = (parsed: Pick<ParsedProductImportFile, 'fileName' | 'headers' | 'rows'>, mapping: SupplierImportColumnMapping): string => productImportKey(parsed, mapping, 'simp')
