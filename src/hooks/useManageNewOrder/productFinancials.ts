import { formatMinor, minor } from 'exact-cart-totals'

import { recordedAmount as amount } from './financial'

import type { InboxCalculatedExtra, InboxCalculatedLine, InboxLineTax } from './financial'

type Tone = 'pending' | 'progress' | 'submitted' | 'review' | 'success' | 'failed' | 'expired'

export interface FinancialTag { label: string, tone: Tone }
export interface FinancialRow {
  key: string
  label: string
  value: string | null
  unit: 'MONEY' | 'PERCENT' | 'COUNT' | 'TEXT'
  effect: 'ADD' | 'SUBTRACT' | 'INFO' | 'TOTAL'
  emphasis?: 'muted' | 'normal' | 'strong' | 'total'
  hint?: string
  tag?: FinancialTag
  level?: 0 | 1
  alwaysVisible?: boolean
}
export interface FinancialGroup {
  id: 'original' | 'discounts' | 'taxes' | 'extras' | 'consolidation'
  title: string
  icon: 'IconBox' | 'IconTag' | 'IconInvoice' | 'IconPlus' | 'IconDollar'
  tags?: FinancialTag[]
  rows: FinancialRow[]
  note?: string
}
export interface SaleProductFinancials {
  groups: FinancialGroup[]
  calculation?: { steps: { key: string, label: string, value: string, operator: '' | '+' | '−' | '=' }[] }
  unreconciled?: boolean
}

export interface SoldExtraForFinancials {
  id: string
  label: string
  quantity: number | null
  unitPrice: string | null
  net: string | null
  /** Verified settlement of this extra, when its identity and quantity matched. */
  verified?: InboxCalculatedExtra
}

export interface LineFinancialsInput {
  line: InboxCalculatedLine
  quantity: number | null
  courtesy: boolean
  extras: readonly SoldExtraForFinancials[]
  taxLabel: (code: string, kind?: string) => string
}

/** Tax codes that say "no tax is due", as named by the tax module. */
const TAX_STATUS: Record<string, FinancialTag> = {
  IVA_EXENTO: { label: 'Exento', tone: 'success' },
  IVA_EXCLUIDO: { label: 'Excluido', tone: 'expired' },
  NO_GRAVADO: { label: 'No gravado', tone: 'expired' }
}

const positive = (value: string | null): boolean => value !== null && !value.startsWith('-') && /[1-9]/.test(value)
/**
 * Exact minor-unit value of a recorded amount.
 * @param value - Recorded decimal amount.
 * @returns Minor units, or null when absent or malformed.
 */
const raw = (value: unknown): bigint | null => { try { return value === null || value === undefined ? null : minor(value) } catch { return null } }

/**
 * The engine causes the per-unit tax of a courtesy but charges it to the merchant, never to the
 * customer. Its explicit flag wins; older snapshots without it fall back to the same rule.
 * @param tax - Tax snapshot of the line or extra.
 * @param free - Whether the owning line is a courtesy.
 * @returns True when the merchant bears the tax.
 */
export const borneByMerchant = (tax: InboxLineTax, free: boolean): boolean => tax.borneByMerchant === true || (free && tax.kind === 'PER_UNIT')
/**
 * Tax added on top of the price, therefore part of the line total.
 * @param tax - Tax snapshot, if any.
 * @param free - Whether the owning line is a courtesy.
 * @returns Minor units added to the line, or null when the charged amount is malformed.
 */
const charged = (tax: InboxLineTax | null | undefined, free: boolean): bigint | null =>
  tax && !tax.included && !borneByMerchant(tax, free) ? raw(tax.amount) : 0n

/**
 * Tax charged on top of a line: its own and that of every extra, matched or not. The engine adds
 * all of it to netTotal and records it in vatAmount.
 * @param line - Verified line.
 * @param free - Whether the line is a courtesy.
 * @returns Minor units charged on top, or null when any charged amount is malformed.
 */
export function chargedTax (line: InboxCalculatedLine, free: boolean): bigint | null {
  let added = charged(line.tax, free)
  for (const extra of line.extras ?? []) {
    const part = charged(extra?.tax, false)
    added = added === null || part === null ? null : added + part
  }

  return added
}

/**
 * Legacy VAT: recorded VAT beyond what the tax snapshots of the line and its extras explain.
 * @param line - Verified line.
 * @param free - Whether the line is a courtesy.
 * @returns True when the recorded VAT exceeds the charged tax of the snapshots.
 */
export function legacyRecordedVat (line: InboxCalculatedLine, free: boolean): boolean {
  const recorded = raw(line.vatAmount)
  const added = chargedTax(line, free)

  return recorded !== null && added !== null && recorded > added
}

/**
 * Display percentage of the commercial discount over the gross line (product and extras), the
 * amount the customer sees. Exact: half-up to two decimals, capped at 100.
 * @param line - Verified line.
 * @returns Percentage, or null when there is no positive discount or no readable positive base.
 */
export function lineDiscountPercent (line: InboxCalculatedLine): number | null {
  const discount = raw(line.commercialDiscountAmount)
  const base = raw(line.lineSubtotal)
  if (discount === null || base === null || discount <= 0n || base <= 0n) return null
  const hundredths = (discount * 20000n + base) / (2n * base)

  return Number(hundredths > 10000n ? 10000n : hundredths) / 100
}

/**
 * A monetary row, omitted when the amount was not recorded.
 * @param key - Stable row key.
 * @param label - Readable label.
 * @param value - Recorded amount.
 * @param extra - Presentation options.
 * @returns Zero or one row.
 */
function money (key: string, label: string, value: unknown, extra: Partial<FinancialRow> = {}): FinancialRow[] {
  const settled = amount(value)

  return settled === null ? [] : [{ key, label, value: settled, unit: 'MONEY', effect: 'INFO', ...extra }]
}

/**
 * Rows and classification of a tax snapshot.
 * @param prefix - Row key prefix.
 * @param tax - Tax recorded with the sale.
 * @param free - Whether the owning line is a courtesy.
 * @param taxLabel - Labeller of the tax.
 * @param level - Row depth.
 * @returns Rows and the matching tag.
 */
function taxRows (prefix: string, tax: InboxLineTax, free: boolean, taxLabel: LineFinancialsInput['taxLabel'], level: 0 | 1): { rows: FinancialRow[], tag: FinancialTag | undefined } {
  const merchant = borneByMerchant(tax, free)
  const status = TAX_STATUS[tax.code]
  const tag = status ?? (merchant ? { label: 'Asumido por el comercio', tone: 'review' as const } : tax.included ? { label: 'Impuesto incluido', tone: 'success' as const } : { label: 'Impuesto adicional', tone: 'progress' as const })
  const rate = tax.kind === 'PER_UNIT'
    ? money(`${prefix}-rate`, 'Tarifa por unidad', tax.rate, { level, alwaysVisible: true, emphasis: 'muted' })
    : [{ key: `${prefix}-rate`, label: 'Tarifa aplicada', value: String(tax.rate), unit: 'PERCENT' as const, effect: 'INFO' as const, level, alwaysVisible: true, emphasis: 'muted' as const }]

  return {
    tag,
    rows: [
      { key: `${prefix}-type`, label: 'Impuesto', value: taxLabel(tax.code, tax.kind), unit: 'TEXT', effect: 'INFO', level, alwaysVisible: true, emphasis: 'muted' },
      ...rate,
      ...money(`${prefix}-base`, 'Base gravable', tax.base, { level, alwaysVisible: true, emphasis: 'muted', hint: 'Importe sobre el que se calcula el impuesto.' }),
      ...money(`${prefix}-amount`, merchant ? 'Impuesto causado, asumido por el comercio' : tax.included ? 'Impuesto incluido en el precio' : 'Impuesto adicional', tax.amount, {
        level, alwaysVisible: true, emphasis: 'strong', effect: tax.included || merchant ? 'INFO' : 'ADD',
        hint: merchant ? 'El comercio lo asume; no se cobra al cliente ni forma parte del total de la línea.' : tax.included ? 'Ya está dentro del precio: no se suma otra vez al total.' : 'Se cobra encima del precio y forma parte del total de la línea.'
      })
    ]
  }
}

/**
 * Organises the settled amounts of one line by accounting concept. It copies recorded values and
 * labels them; the only arithmetic is an exact reconciliation check that decides whether the
 * composition can be shown.
 * @param input - Verified line, its sold extras and the tax labeller.
 * @param input.line
 * @param input.quantity
 * @param input.courtesy
 * @param input.extras
 * @param input.taxLabel
 * @returns Grouped financials ready to render.
 */
export function buildLineFinancials ({ line, quantity, courtesy, extras, taxLabel }: LineFinancialsInput): SaleProductFinancials {
  const groups: FinancialGroup[] = []
  const commercial = amount(line.commercialDiscountAmount)
  const own = amount(line.discountAmount)
  const global = amount(line.globalDiscountAmount)

  groups.push({
    id: 'original',
    title: 'Valor original',
    icon: 'IconBox',
    rows: [
      ...(quantity === null ? [] : [{ key: 'quantity', label: 'Cantidad registrada', value: String(quantity), unit: 'COUNT' as const, effect: 'INFO' as const, emphasis: 'muted' as const }]),
      ...money('unitPrice', 'Precio unitario registrado', line.unitPrice, { hint: 'Precio por unidad guardado al vender. No cambia si el catálogo se actualiza después.' }),
      ...money('originalProductTotal', 'Valor original del producto', line.originalProductTotal, { hint: 'Cantidad por precio de catálogo registrado, antes de cortesías y descuentos.' }),
      ...money('productGross', 'Producto antes de descuentos', line.productGross, { hint: 'Parte del producto principal que se cobra antes de descuentos. En una cortesía es cero.' }),
      ...money('extrasTotal', 'Complementos antes de descuentos', line.extrasTotal),
      ...money('lineSubtotal', 'Subtotal bruto de la línea', line.lineSubtotal, { emphasis: 'strong', hint: 'Producto más complementos antes de descuentos.' })
    ]
  })

  const discountTags: FinancialTag[] = []
  if (courtesy) discountTags.push({ label: 'Cortesía', tone: 'submitted' })
  if (positive(own)) discountTags.push({ label: 'Descuento de la línea', tone: 'success' })
  if (positive(global)) discountTags.push({ label: 'Descuento global', tone: 'success' })
  if (commercial !== null && !positive(commercial) && !courtesy) discountTags.push({ label: 'Sin descuentos', tone: 'expired' })
  const percent = lineDiscountPercent(line)
  groups.push({
    id: 'discounts',
    title: 'Descuentos y beneficios',
    icon: 'IconTag',
    tags: discountTags,
    rows: [
      ...money('courtesyAmount', 'Cortesía del producto', line.courtesyAmount, { hint: 'Valor del producto entregado sin costo.' }),
      ...money('discountAmount', 'Descuento propio de la línea', line.discountAmount, { effect: 'SUBTRACT', hint: 'Descuento definido sobre esta línea.' }),
      ...money('discountableSubtotal', 'Base del descuento global', line.discountableSubtotal, { hint: 'Importe de la línea sobre el que se reparte el descuento global de la venta.' }),
      ...money('globalDiscountAmount', 'Descuento global asignado', line.globalDiscountAmount, { effect: 'SUBTRACT', hint: 'Porción del descuento de toda la venta que le tocó a esta línea.' }),
      ...money('commercialDiscountAmount', 'Descuento comercial de la línea', line.commercialDiscountAmount, {
        effect: 'SUBTRACT', emphasis: 'strong', hint: 'Suma del descuento propio y del global asignado: lo que la línea dejó de cobrar.'
      }),
      ...(percent !== null
        ? [{ key: 'discountPercent', label: 'Porcentaje sobre el subtotal bruto', value: String(percent), unit: 'PERCENT' as const, effect: 'SUBTRACT' as const, emphasis: 'muted' as const, hint: 'Solo informativo: descuento comercial entre el subtotal bruto de la línea (producto y complementos).' }]
        : [])
    ]
  })

  const added = chargedTax(line, courtesy)
  const taxRowsList: FinancialRow[] = []
  const taxTags: FinancialTag[] = []
  if (line.tax) {
    const built = taxRows('tax', line.tax, courtesy, taxLabel, 0)
    taxRowsList.push(...built.rows)
    if (built.tag) taxTags.push(built.tag)
  }
  const recordedVat = raw(line.vatAmount)
  if (recordedVat !== null && (added === null ? recordedVat > 0n : recordedVat !== added)) {
    taxRowsList.push(...money('vatAmount', 'Impuestos sumados al precio (línea)', line.vatAmount, { alwaysVisible: true, hint: 'Impuestos de la línea que se suman al precio y forman parte de su total.' }))
  }
  if (taxRowsList.length > 0) groups.push({ id: 'taxes', title: 'Impuestos', icon: 'IconInvoice', tags: taxTags, rows: taxRowsList })

  if (extras.length > 0) {
    const rows: FinancialRow[] = []
    for (const extra of extras) {
      const verified = extra.verified
      rows.push(...money(`extra-${extra.id}`, `${extra.quantity ?? '—'}× ${extra.label}`, verified ? verified.net : extra.net, {
        effect: 'ADD', emphasis: 'strong', tag: verified ? undefined : { label: 'Importe registrado', tone: 'expired' }
      }))
      if (verified) {
        rows.push(
          ...money(`extra-${extra.id}-unit`, 'Precio unitario', extra.unitPrice, { level: 1, emphasis: 'muted' }),
          ...money(`extra-${extra.id}-gross`, 'Importe original', verified.gross, { level: 1, emphasis: 'muted' }),
          ...money(`extra-${extra.id}-discount`, 'Descuento del complemento', verified.discountAmount, { level: 1, effect: 'SUBTRACT', emphasis: 'muted' })
        )
        if (verified.tax) rows.push(...taxRows(`extra-${extra.id}-tax`, verified.tax, false, taxLabel, 1).rows)
      }
    }
    groups.push({ id: 'extras', title: 'Complementos y personalizaciones', icon: 'IconPlus', rows })
  }

  groups.push({
    id: 'consolidation',
    title: 'Consolidación de la línea',
    icon: 'IconDollar',
    rows: [
      ...money('productNet', 'Neto del producto', line.productNet, { hint: 'Producto principal después de descuentos, sin complementos.' }),
      ...money('extrasNet', 'Neto de complementos', line.extrasNet),
      ...money('netTotal', 'Total de la línea', line.netTotal, { effect: 'TOTAL', emphasis: 'total', hint: 'Importe definitivo de esta línea. No incluye propina ni otras líneas: el total de la venta está en el resumen de pago.' })
    ]
  })

  // Composition: shown only when the recorded amounts add up exactly. Legacy lines (no tax snapshot
  // but a recorded VAT) cannot be reconciled from these fields, so they are neither explained nor flagged.
  const subtotal = raw(line.lineSubtotal)
  const discount = raw(line.commercialDiscountAmount)
  const total = raw(line.netTotal)
  const legacyVat = legacyRecordedVat(line, courtesy)
  let calculation: SaleProductFinancials['calculation']
  let unreconciled = false
  // An unreadable component (including a malformed charged tax) neither explains nor flags the line.
  if (subtotal !== null && discount !== null && total !== null && added !== null && !legacyVat) {
    if (subtotal - discount + added === total) {
      const steps: NonNullable<SaleProductFinancials['calculation']>['steps'] = [{ key: 'subtotal', label: 'Subtotal de la línea (producto y complementos)', value: amount(line.lineSubtotal) as string, operator: '' }]
      if (discount > 0n) steps.push({ key: 'discount', label: 'Descuentos aplicados', value: amount(line.commercialDiscountAmount) as string, operator: '−' })
      if (added > 0n) steps.push({ key: 'tax', label: 'Impuestos adicionales', value: formatMinor(added), operator: '+' })
      steps.push({ key: 'total', label: 'Total de la línea', value: amount(line.netTotal) as string, operator: '=' })
      calculation = { steps }
    } else {
      unreconciled = true
    }
  }

  return { groups, calculation, unreconciled: unreconciled || undefined }
}
