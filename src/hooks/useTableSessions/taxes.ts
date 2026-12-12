import { computeLineTax, minor, moneyNumber } from 'exact-cart-totals'

import { effectiveTaxFields, resolveCartLineTax, type LineTaxCategory, type LineTaxProfile, type ProductTaxFields } from '../useSales/helpers/line-tax.utils'

/** Impuesto de una línea de la cuenta, resuelto con la misma regla que el POS. */
export interface LineTaxView {
  code: string
  /** Etiqueta corta: "IVA 19%", "INC 8%" o la del catálogo (impuestos por unidad / no gravado). */
  label: string
  rate: number
  /** true = incluido en el precio (informativo); false = se suma al cobrar. */
  included: boolean
  base: number
  amount: number
}

export interface TableSessionTaxRow {
  code: string
  label: string
  rate: number
  included: boolean
  base: number
  amount: number
}

export interface TableSessionTaxes {
  lines: Record<string, LineTaxView | null>
  totals: {
    /** Impuesto contenido en el precio (no cambia el cobro). */
    included: number
    /** Impuesto que el POS sumará al cobrar. */
    added: number
    /** Desglose por tarifa (solo filas con impuesto). */
    byCode: TableSessionTaxRow[]
  }
  /** Lo que se cobrará: pendiente + impuestos excluidos (null sin `pendingTotal`). */
  chargeTotal: number | null
  /** Problema que impide resolver (catálogo sin cargar o código desconocido); '' si ninguno. */
  issue: string
}

export interface TableSessionTaxItem {
  itemId: string
  quantity: number
  lineTotal: string
  status: 'ACTIVE' | 'VOID'
  product?: (ProductTaxFields & { taxPreview?: { code?: string | null; included?: boolean | null } | null }) | null
}

type CategoryWithLabel = LineTaxCategory & { label?: string | null }

const shortLabel = (category: CategoryWithLabel | undefined, code: string, rate: number): string => {
  if (category?.kind === 'PERCENT' && (category.family === 'IVA' || category.family === 'INC')) return `${category.family} ${rate}%`
  return category?.label?.trim() || code
}

/**
 * Impuestos de las líneas ACTIVE de una cuenta de mesa: resolución del POS (`resolveCartLineTax`)
 * y `computeLineTax` sobre el neto de la línea (`lineTotal`, ya con extras).
 * @param items líneas de la cuenta.
 * @param profile perfil fiscal de la tienda.
 * @param categories catálogo con la tasa vigente.
 * @param pendingTotal pendiente de la cuenta, para `chargeTotal`.
 * @returns impuesto por línea, totales y monto a cobrar.
 */
export const tableSessionTaxes = (
  items: readonly TableSessionTaxItem[] | null | undefined,
  profile: LineTaxProfile | null | undefined,
  categories: readonly CategoryWithLabel[],
  pendingTotal?: string | number | null
): TableSessionTaxes => {
  const lines: Record<string, LineTaxView | null> = {}
  const rows = new Map<string, { row: TableSessionTaxRow; base: bigint; amount: bigint }>()
  let included = 0n
  let added = 0n
  let issue = ''
  const list = (items ?? []).filter(item => item.status === 'ACTIVE')
  const enabled = Boolean(profile?.taxEnabled)
  if (enabled && list.length && !categories.length) issue = 'Cargando el catálogo de impuestos…'

  for (const item of list) {
    lines[item.itemId] = null
    if (!enabled || issue) continue
    let tax
    try {
      tax = resolveCartLineTax({ ...item.product, ...effectiveTaxFields(item.product) }, profile, categories)
    } catch (e) {
      issue = e instanceof Error ? e.message : 'Impuesto no resoluble'
      continue
    }
    if (!tax) continue
    let result
    try {
      result = computeLineTax(minor(item.lineTotal, 'lineTotal'), tax, item.quantity)
    } catch (e) {
      // H11: un importe o cantidad inválidos no se muestran como impuesto 0: aviso, la cuenta sigue abierta.
      issue = e instanceof Error ? e.message : 'Impuesto no calculable'
      continue
    }
    const rate = Number(tax.rate)
    const label = shortLabel(categories.find(c => c.code === tax.code), tax.code, rate)
    lines[item.itemId] = { code: tax.code, label, rate, included: tax.included, base: result.base, amount: result.amount }
    if (result.amountMinor === 0n) continue
    if (tax.included) included += result.amountMinor
    else added += result.amountMinor
    const key = `${tax.code}|${tax.included ? 'I' : 'E'}`
    const acc = rows.get(key) ?? { row: { code: tax.code, label, rate, included: tax.included, base: 0, amount: 0 }, base: 0n, amount: 0n }
    acc.base += result.baseMinor
    acc.amount += result.amountMinor
    rows.set(key, acc)
  }

  const byCode = [...rows.values()].map(({ row, base, amount }) => ({ ...row, base: moneyNumber(base), amount: moneyNumber(amount) }))
  const pending = pendingTotal === null || pendingTotal === undefined ? null : minor(pendingTotal, 'pendingTotal')

  return {
    lines,
    totals: { included: moneyNumber(included), added: moneyNumber(added), byCode },
    chargeTotal: pending === null ? null : moneyNumber(pending + added),
    issue
  }
}
