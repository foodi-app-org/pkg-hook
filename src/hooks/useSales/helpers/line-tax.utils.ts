import type { LineTax } from 'exact-cart-totals'

/** Perfil fiscal mínimo para resolver (coincide con `StoreTaxProfile` de useTaxes). */
export interface LineTaxProfile {
  taxEnabled: boolean
  regime?: string | null
  defaultTaxCode?: string | null
  pricesIncludeTax?: boolean | null
}

/** Categoría del catálogo con la tasa vigente hoy (`taxCategories`). */
export interface LineTaxCategory {
  code: string
  family: string
  kind: string
  rate?: number | null
  amountPerUnit?: number | null
}

export interface ProductTaxFields {
  taxCode?: string | null
  priceIncludesTax?: boolean | null
  /**
   * Impuesto efectivo que resolvió el back (`taxPreview`): incluye categoría y actividad de la
   * categoría, niveles que el POS no conoce. null/ausente = sin vista previa (cae a la tienda).
   */
  effectiveTaxCode?: string | null
  effectiveTaxIncluded?: boolean | null
}

/**
 * Campos efectivos desde el `taxPreview` del producto (GraphQL ProductFood).
 * @param product producto con `taxPreview { code included }`.
 * @returns código e "incluido" efectivos; null si no hay vista previa.
 */
export const effectiveTaxFields = (
  product: { taxPreview?: { code?: string | null; included?: boolean | null } | null } | null | undefined
): { effectiveTaxCode: string | null; effectiveTaxIncluded: boolean | null } => ({
  effectiveTaxCode: product?.taxPreview?.code ?? null,
  effectiveTaxIncluded: product?.taxPreview?.included ?? null
})

// '' o espacios = sin código (igual que blankToNull del back).
const blankToNull = (code: string | null | undefined): string | null =>
  typeof code === 'string' && code.trim() ? code.trim() : null

/**
 * Impuesto efectivo de una línea del POS (misma regla que
 * front-back-server/src/modules/taxes/domain/resolve-line-tax.ts):
 * - `taxEnabled` false → null (nada cambia).
 * - Código = producto ?? efectivo del back (`taxPreview`: categoría → actividad de la categoría → tienda)
 *   ?? default de la tienda; sin ninguno → NO_GRAVADO (R5.09, igual que register-sale del back).
 * - NO_RESPONSABLE_IVA → categorías de familia IVA pasan a NO_GRAVADO.
 * - included = producto ?? efectivo del back ?? tienda ?? true (Ley 1480 art. 26).
 * Lanza si el código no está en el catálogo cargado (el back también rechaza la venta).
 * @param product campos fiscales del producto.
 * @param profile perfil fiscal de la tienda.
 * @param categories catálogo con la tasa vigente.
 * @returns impuesto de la línea o null.
 */
export const resolveCartLineTax = (
  product: ProductTaxFields,
  profile: LineTaxProfile | null | undefined,
  categories: readonly LineTaxCategory[]
): LineTax | null => {
  if (!profile?.taxEnabled) return null
  const rawCode = blankToNull(product.taxCode) ?? blankToNull(product.effectiveTaxCode) ?? blankToNull(profile.defaultTaxCode) ?? 'NO_GRAVADO'
  const find = (code: string) => categories.find(c => c.code === code)
  let category = find(rawCode)
  if (!category) throw new Error(`Categoría de impuesto desconocida: ${rawCode}`)
  if (profile.regime === 'NO_RESPONSABLE_IVA' && category.family === 'IVA') {
    category = find('NO_GRAVADO')
    if (!category) throw new Error('Categoría de impuesto desconocida: NO_GRAVADO')
  }
  const included = product.priceIncludesTax ?? product.effectiveTaxIncluded ?? profile.pricesIncludeTax ?? true
  return category.kind === 'PER_UNIT'
    ? { code: category.code, kind: 'PER_UNIT', rate: 0, amountPerUnit: Number(category.amountPerUnit ?? 0), included }
    : { code: category.code, kind: 'PERCENT', rate: Number(category.rate ?? 0), included }
}

/**
 * Carrito con el impuesto efectivo por línea (`tax`). Sin impuestos activos devuelve el mismo arreglo.
 * @param products líneas del carrito.
 * @param profile perfil fiscal de la tienda.
 * @param categories catálogo con la tasa vigente.
 * @returns líneas y el problema que bloquea el cobro (catálogo sin cargar o código desconocido).
 */
export const withCartTaxes = <T extends ProductTaxFields>(
  products: readonly T[] | null | undefined,
  profile: LineTaxProfile | null | undefined,
  categories: readonly LineTaxCategory[]
): { products: Array<T & { tax?: LineTax }>; issue: string; active: boolean } => {
  const list = Array.isArray(products) ? products : []
  if (!profile?.taxEnabled) return { products: list as Array<T & { tax?: LineTax }>, issue: '', active: false }
  if (list.length && !categories.length) return { products: list as Array<T & { tax?: LineTax }>, issue: 'Cargando el catálogo de impuestos…', active: true }
  try {
    const taxed = list.map(p => {
      const tax = resolveCartLineTax(p, profile, categories)
      const rest: Record<string, unknown> = { ...p }
      delete rest.tax
      return (tax ? { ...rest, tax } : rest) as T & { tax?: LineTax }
    })
    return { products: taxed, issue: '', active: true }
  } catch (e) {
    return { products: list as Array<T & { tax?: LineTax }>, issue: e instanceof Error ? e.message : 'Impuesto no resoluble', active: true }
  }
}
