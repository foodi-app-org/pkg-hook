// Códigos del catálogo fiscal del back (modules/taxes/domain/tax-catalog).
export const TAX_CODES = [
  'IVA_19',
  'IVA_5',
  'IVA_EXENTO',
  'IVA_EXCLUIDO',
  'INC_8',
  'NO_GRAVADO',
  'INC_BOLSA'
] as const

export type TaxCode = typeof TAX_CODES[number]

// Valor de la UI para "precio incluye impuesto": '' = hereda de la tienda.
export type PriceIncludesTaxChoice = '' | 'true' | 'false'

// '' / null / undefined → null (hereda el default de la tienda).
export const toTaxCodeInput = (value: unknown): string | null => {
  const code = `${value ?? ''}`.trim()
  return code === '' ? null : code
}

// true/'true' → true, false/'false' → false, cualquier otro → null (hereda).
export const toPriceIncludesTaxInput = (value: unknown): boolean | null => {
  if (value === true || value === 'true') return true
  if (value === false || value === 'false') return false
  return null
}

// Valor del producto (boolean | null) → opción del selector.
export const toPriceIncludesTaxChoice = (value: unknown): PriceIncludesTaxChoice => {
  const parsed = toPriceIncludesTaxInput(value)
  return parsed === null ? '' : parsed ? 'true' : 'false'
}

// Campos fiscales del input de crear/editar producto. Siempre se envían:
// null explícito = heredar de la tienda.
export const buildProductTaxInput = (
  values: { taxCode?: unknown, priceIncludesTax?: unknown } | null | undefined
): { taxCode: string | null, priceIncludesTax: boolean | null } => ({
  taxCode: toTaxCodeInput(values?.taxCode),
  priceIncludesTax: toPriceIncludesTaxInput(values?.priceIncludesTax)
})

// Alias aceptados de la columna legacy del vat (plantilla vieja vs. hook de carga).
export const EXCEL_TAX_PERCENT_HEADERS = ['IMPUESTO (%)', 'TAX (%)'] as const
export const EXCEL_TAX_CATEGORY_HEADER = 'CATEGORÍA IMPUESTO'
const EXCEL_TAX_CATEGORY_ALIASES = [EXCEL_TAX_CATEGORY_HEADER, 'CATEGORIA IMPUESTO']

const isBlank = (value: unknown) => value === undefined || value === null || `${value}`.trim() === ''

// vat legacy de la fila: primer alias con valor; undefined si no viene.
export const readExcelVat = (row: Record<string, unknown>): unknown => {
  const header = EXCEL_TAX_PERCENT_HEADERS.find(name => !isBlank(row?.[name]))
  return header ? row[header] : undefined
}

// Código de categoría de la fila (mayúsculas); null si la columna no viene o está vacía.
export const readExcelTaxCode = (row: Record<string, unknown>): string | null => {
  const header = EXCEL_TAX_CATEGORY_ALIASES.find(name => !isBlank(row?.[name]))
  return header ? `${row[header]}`.trim().toUpperCase() : null
}

const YMD = /^\d{4}-\d{2}-\d{2}$/

export const DEFAULT_TAX_TIME_ZONE = 'America/Bogota'

// Desfase UTC (minutos) de la zona en el instante dado; lanza si la zona no es IANA válida.
const offsetAt = (instant: number, timeZone: string): number => {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(new Date(instant))
  const get = (type: string) => Number(parts.find(part => part.type === type)?.value)
  return (Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second')) - Math.floor(instant / 1000) * 1000) / 60000
}

// Hora civil local (YYYY-MM-DD + HH:mm:ss.SSS) de la zona → ISO con su desfase (respeta horario de verano).
const localIso = (ymd: string, time: string, timeZone: string): string => {
  const wall = Date.parse(`${ymd}T${time}Z`)
  const offset = offsetAt(wall - offsetAt(wall, timeZone) * 60000, timeZone)
  const abs = Math.abs(offset)
  return `${ymd}T${time}${offset < 0 ? '-' : '+'}${String(Math.floor(abs / 60)).padStart(2, '0')}:${String(abs % 60).padStart(2, '0')}`
}

// Día civil de Bogotá (YYYY-MM-DD) → instantes que el back reduce al mismo día. El reporte fiscal
// corta SIEMPRE en hora de Colombia (back: TAX_REPORT_TIMEZONE), sin importar la zona del comercio,
// para que la vista cuadre con el exporte. null si alguna fecha es inválida.
export const toTaxReportVariables = (
  from: string | null | undefined,
  to: string | null | undefined
): { from: string, to: string } | null => {
  if (!from || !to || !YMD.test(from) || !YMD.test(to) || to < from) return null
  return { from: localIso(from, '00:00:00.000', DEFAULT_TAX_TIME_ZONE), to: localIso(to, '23:59:59.999', DEFAULT_TAX_TIME_ZONE) }
}

interface FocusTargets {
  window: Pick<EventTarget, 'addEventListener' | 'removeEventListener'>
  document: Pick<EventTarget, 'addEventListener' | 'removeEventListener'> & { visibilityState?: string }
}

/**
 * R9.08: refresca (perfil/catálogo fiscal) al enfocar la ventana o al volver visible la pestaña,
 * para que un POS abierto se entere de cambios fiscales antes de cobrar.
 * @param targets ventana y documento donde escuchar.
 * @param refetch consulta a releer.
 * @param shouldRefresh limita la frecuencia (p. ej. un RefreshGate compartido); por defecto siempre relee.
 * @returns desuscripción.
 */
export const subscribeRefetchOnFocus = (
  targets: FocusTargets,
  refetch: () => Promise<unknown>,
  shouldRefresh: () => boolean = () => true
): (() => void) => {
  const refresh = () => {
    if (targets.document.visibilityState === 'hidden') return
    if (!shouldRefresh()) return
    void refetch().catch(() => undefined)
  }
  targets.window.addEventListener('focus', refresh)
  targets.document.addEventListener('visibilitychange', refresh)
  return () => {
    targets.window.removeEventListener('focus', refresh)
    targets.document.removeEventListener('visibilitychange', refresh)
  }
}
