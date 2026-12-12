import { formatMinor, minor } from 'exact-cart-totals'

export interface InboxFinancialRow {
  key: string
  label: string
  value: string
  unit: 'MONEY' | 'PERCENT' | 'TEXT'
  effect: 'ADD' | 'SUBTRACT' | 'INFO' | 'TOTAL'
}
export interface InboxFinancialDetail {
  rows: InboxFinancialRow[]
  calculationRows: InboxFinancialRow[]
  warnings: string[]
  verified: boolean
  roundingMessage?: string | null
}
export interface InboxLineTax {
  code: string
  kind: string
  rate: number
  base: number
  amount: number
  included: boolean
  /** Set by the engine when the tax is caused but borne by the merchant (per-unit tax of a courtesy). */
  borneByMerchant?: boolean
}
export interface InboxCalculatedExtra {
  id: string
  quantity: number
  gross?: number
  discountAmount?: number
  net: number
  tax?: InboxLineTax | null
}
export interface InboxCalculatedLine {
  id: string
  quantity: number
  free: boolean
  unitPrice?: number
  extrasTotal?: number
  lineSubtotal?: number
  vatAmount?: number
  discountAmount?: number
  originalProductTotal?: number | null
  courtesyAmount?: number | null
  productGross?: number
  discountableSubtotal?: number
  globalDiscountAmount?: number
  commercialDiscountAmount?: number
  productNet?: number
  extrasNet?: number
  netTotal: number
  tax?: InboxLineTax | null
  extras?: InboxCalculatedExtra[] | null
}
export interface InboxFinancialSnapshot {
  source?: string
  valid?: boolean
  issues?: string[]
  currency: string
  breakdownVerified: boolean
  exact: Partial<Record<string, string | null>>
  summary?: { key: string, name: string, exactValue: string, unit: 'MONEY' | 'PERCENT', effect: InboxFinancialRow['effect'] }[]
  tax?: { exact?: { includedTotal?: string | null, addedTotal?: string | null } | null } | null
  calculated?: {
    exact?: Partial<Record<string, string | null>>
    globalDiscountType?: string
    globalDiscountPercent?: number
    globalDiscountRequestedValue?: number
    protectedExtras?: number
    taxIncluded?: number
    taxAdded?: number
    taxTotal?: number
    taxBase?: number
    taxBorneByMerchant?: number
    warnings?: string[]
    lines?: InboxCalculatedLine[] | null
  } | null
}

/**
 * Matches the detail page rule for showing persisted receipt calculations.
 * @param financials - Financial response from getOneSalesStore.
 * @returns Whether its persisted calculation is trusted by the detail page.
 */
export function isInboxBreakdownVerified(financials?: InboxFinancialSnapshot | null): boolean {
  return financials?.source === 'persisted' && financials.valid === true && financials.breakdownVerified === true
}
export interface InboxFinancialSource {
  financials?: InboxFinancialSnapshot | null
  taxSummary?: { taxCode: string, taxKind: string, rate: number, base: number, tax: number, lineCount: number }[] | null
  cashRounding?: { applied: boolean, saleTotalMinor: string, collectedMinor: string, roundingMinor: string, message?: string | null } | null
}

export const ENGINE_MONEY_LABELS: Record<string, string> = {
  subtotal: 'Subtotal de productos y complementos', productGross: 'Productos antes de descuentos',
  extraGross: 'Complementos antes de descuentos', totalVat: 'Impuestos sumados al precio',
  totalDiscounts: 'Descuentos de las líneas', grandTotal: 'Total previo al descuento global',
  discountableSubtotal: 'Base del descuento global', globalDiscountValue: 'Descuento global aplicado',
  discountAmount: 'Descuento comercial total', netTotal: 'Neto de mercancía', productNet: 'Neto de productos',
  extraNet: 'Neto de complementos', delivery: 'Domicilio cobrado en POS', tip: 'Propina',
  payableTotal: 'Total a pagar', courtesyAmount: 'Valor de cortesías', nominalGross: 'Valor nominal',
  protectedExtras: 'Importes protegidos del descuento', taxIncluded: 'Impuestos incluidos',
  taxAdded: 'Impuestos adicionales', taxTotal: 'Impuestos totales causados', taxBase: 'Base gravable',
  taxBorneByMerchant: 'Impuestos asumidos por el comercio'
}
const LINE_MONEY_LABELS: Record<string, string> = {
  unitPrice: 'Precio unitario registrado', originalProductTotal: 'Valor original del producto',
  productGross: 'Producto antes de descuentos', extrasTotal: 'Complementos antes de descuentos',
  lineSubtotal: 'Subtotal de la línea', courtesyAmount: 'Cortesía del producto',
  discountAmount: 'Descuento propio de la línea', discountableSubtotal: 'Base del descuento global',
  globalDiscountAmount: 'Descuento global asignado', commercialDiscountAmount: 'Descuento comercial de la línea',
  vatAmount: 'Impuestos de la línea', productNet: 'Neto del producto', extrasNet: 'Neto de complementos', netTotal: 'Total de la línea'
}

/**
 * Reads an exact recorded monetary value, preserving absent data.
 * @param value - Canonical historical value.
 * @returns Canonical decimal or null.
 */
export function recordedAmount(value: unknown): string | null {
  if (value === null || value === undefined) return null
  try { return formatMinor(minor(value)) } catch { return null }
}

/**
 * Compares historical amounts without allowing malformed values to break rendering.
 * @param first - First server amount.
 * @param second - Second server amount.
 * @returns Whether both amounts resolve to the same minor-unit value.
 */
function sameRecordedAmount(first: unknown, second: unknown): boolean {
  try { return first !== null && first !== undefined && second !== null && second !== undefined && minor(first) === minor(second) } catch { return false }
}

/**
 * Maps known money fields without recalculating their amounts.
 * @param values - Values supplied by the calculation engine.
 * @param labels - Supported field labels.
 * @returns Present monetary rows, including zero values.
 */
function moneyRows(values: Record<string, unknown>, labels: Record<string, string>): InboxFinancialRow[] {
  return Object.entries(labels).flatMap(([key, label]) => {
    const value = recordedAmount(values[key])
    return value === null ? [] : [{ key, label, value, unit: 'MONEY' as const, effect: 'INFO' as const }]
  })
}

/**
 * Maps the tax snapshot of a line or extra.
 * @param tax - Tax recorded at the time of sale.
 * @param free - Whether the owning line is a courtesy (its per-unit tax is borne by the merchant).
 * @returns Rate, base and amount with the tax code.
 */
function taxRows(tax?: InboxLineTax | null, free = false): InboxFinancialRow[] {
  if (tax === null || tax === undefined) return []
  const merchant = tax.borneByMerchant === true || (free && tax.kind === 'PER_UNIT')
  return [
    { key: 'tax-code', label: 'Impuesto', value: tax.code, unit: 'TEXT', effect: 'INFO' },
    { key: 'tax-rate', label: tax.kind === 'PER_UNIT' ? 'Impuesto por unidad' : 'Tarifa', value: String(tax.rate), unit: tax.kind === 'PER_UNIT' ? 'MONEY' : 'PERCENT', effect: 'INFO' },
    { key: 'tax-base', label: 'Base gravable', value: String(tax.base), unit: 'MONEY', effect: 'INFO' },
    { key: 'tax-amount', label: merchant ? 'Asumido por el comercio' : tax.included ? 'Impuesto incluido' : 'Impuesto adicional', value: String(tax.amount), unit: 'MONEY', effect: tax.included || merchant ? 'INFO' : 'ADD' }
  ]
}

/**
 * Maps the complete verified breakdown of a sale line.
 * @param line - A line matched to its sold snapshot.
 * @returns Historical line amounts and tax detail.
 */
export function mapLineFinancials(line: InboxCalculatedLine): InboxFinancialRow[] {
  return [...moneyRows({ ...line }, LINE_MONEY_LABELS), ...taxRows(line.tax, line.free)]
}

/**
 * Maps the breakdown of a sold extra.
 * @param extra - An extra matched to its sold snapshot.
 * @returns Gross, discount, net and its own tax snapshot.
 */
export function mapExtraFinancials(extra: InboxCalculatedExtra): InboxFinancialRow[] {
  return [...moneyRows({ ...extra }, { gross: 'Importe original', discountAmount: 'Descuento del complemento', net: 'Neto del complemento' }), ...taxRows(extra.tax)]
}

/**
 * Maps the same financial summary used on the order detail, plus the engine's full calculation.
 * @param sale - Historical financial response.
 * @returns Receipt rows, optional engine detail and reconciliation warnings.
 */
export function mapInboxFinancials(sale: InboxFinancialSource): InboxFinancialDetail | undefined {
  const financials = sale.financials
  if (financials === null || financials === undefined) return undefined
  const verified = isInboxBreakdownVerified(financials)
  const allowedUnverified = new Set(['gross', 'discountAmount', 'netTotal', 'delivery', 'tip', 'payableTotal'])
  const exactNet = financials.exact.netTotal
  const exactPayable = financials.exact.payableTotal
  let rows: InboxFinancialRow[] = (financials.summary ?? [])
    .filter(row => verified || allowedUnverified.has(row.key))
    .filter(row => row.key !== 'payableTotal' && !(sameRecordedAmount(exactNet, exactPayable) && row.key === 'netTotal'))
    .map(row => ({ key: row.key, label: row.name, value: row.exactValue, unit: row.unit, effect: row.effect }))
  if (rows.length === 0) {
    rows.push(...moneyRows({ ...financials.exact }, { gross: 'Subtotal', discountAmount: 'Descuento comercial', netTotal: 'Neto de mercancía', delivery: 'Domicilio cobrado en POS', tip: 'Propina', change: 'Cambio entregado' }))
  } else if (financials.exact.change !== null && financials.exact.change !== undefined) {
    rows.push({ key: 'change', label: 'Cambio entregado', value: financials.exact.change, unit: 'MONEY', effect: 'INFO' })
  }
  const taxKeys = new Set(['totalVat', 'taxIncluded', 'taxAdded'])
  const taxIndex = rows.findIndex(row => taxKeys.has(row.key))
  const receiptTaxRows: InboxFinancialRow[] = []
  const includedTax = recordedAmount(financials.tax?.exact?.includedTotal)
  const addedTax = recordedAmount(financials.tax?.exact?.addedTotal)
  if (addedTax !== null && minor(addedTax) > 0n) receiptTaxRows.push({ key: 'taxAdded', label: 'Impuestos (sumados al precio)', value: addedTax, unit: 'MONEY', effect: 'ADD' })
  if (includedTax !== null && minor(includedTax) > 0n) receiptTaxRows.push({ key: 'taxIncluded', label: 'Impuestos incluidos en los precios', value: includedTax, unit: 'MONEY', effect: 'INFO' })
  if (taxIndex >= 0 || receiptTaxRows.length > 0) {
    const retained = rows.filter(row => !taxKeys.has(row.key))
    retained.splice(taxIndex < 0 ? retained.length : taxIndex, 0, ...receiptTaxRows)
    rows = retained
  }
  for (const [index, tax] of (sale.taxSummary ?? []).entries()) {
    rows.push({ key: `tax-${index}-base`, label: `${tax.taxCode} · base gravable`, value: String(tax.base), unit: 'MONEY', effect: 'INFO' })
    rows.push({ key: `tax-${index}-amount`, label: `${tax.taxCode} · ${tax.taxKind === 'PER_UNIT' ? 'por unidad' : `${tax.rate}%`} · ${tax.lineCount} líneas`, value: String(tax.tax), unit: 'MONEY', effect: 'INFO' })
  }
  const calculated = financials.calculated
  const calculationRows = moneyRows({ ...calculated, ...calculated?.exact }, ENGINE_MONEY_LABELS)
  if (calculated?.globalDiscountType !== undefined) {
    calculationRows.push({ key: 'discount-type', label: 'Tipo de descuento global', value: calculated.globalDiscountType === 'PERCENT' ? 'Porcentaje' : 'Importe fijo', unit: 'TEXT', effect: 'INFO' })
  }
  if (calculated?.globalDiscountPercent !== undefined) calculationRows.push({ key: 'discount-percent', label: 'Porcentaje global aplicado', value: String(calculated.globalDiscountPercent), unit: 'PERCENT', effect: 'INFO' })
  if (calculated?.globalDiscountRequestedValue !== undefined) calculationRows.push({ key: 'discount-request', label: 'Descuento global solicitado', value: String(calculated.globalDiscountRequestedValue), unit: calculated.globalDiscountType === 'PERCENT' ? 'PERCENT' : 'MONEY', effect: 'INFO' })
  const rounding = sale.cashRounding
  if (rounding?.applied === true) {
    for (const [key, label] of Object.entries({ saleTotalMinor: 'Total original antes del redondeo', collectedMinor: 'Cobrado en efectivo', roundingMinor: 'Redondeo de efectivo' })) {
      const raw = rounding[key as 'saleTotalMinor' | 'collectedMinor' | 'roundingMinor']
      if (/^-?\d+$/.test(raw)) {
        const minorValue = BigInt(raw)
        const signedValue = minorValue < 0n ? `-${formatMinor(-minorValue)}` : formatMinor(minorValue)
        rows.push({ key, label, value: signedValue, unit: 'MONEY', effect: key === 'roundingMinor' ? 'SUBTRACT' : 'INFO' })
      }
    }
  }
  if (verified && exactPayable !== null && exactPayable !== undefined && !rows.some(row => row.key === 'payableTotal')) {
    rows.push({ key: 'payableTotal', label: 'Total a pagar', value: exactPayable, unit: 'MONEY', effect: 'TOTAL' })
  }
  return { rows, calculationRows, warnings: [...new Set([...(financials.issues ?? []), ...(calculated?.warnings ?? [])])], verified, roundingMessage: rounding?.applied === true ? rounding.message : null }
}
