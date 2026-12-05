import type { LineTax } from 'exact-cart-totals'

/** Perfil fiscal mínimo para resolver (coincide con `StoreTaxProfile` de useTaxes). */
export interface LineTaxProfile {
  taxEnabled: boolean
  regime?: string | null
  /** C1: responsable de IVA efectivo que resolvió el back; ausente/null = se deriva del régimen. */
  vatResponsible?: boolean | null
  defaultTaxCode?: string | null
  pricesIncludeTax?: boolean | null
}

/** Categoría del catálogo con la tasa vigente hoy (`taxCategories`). */
export interface LineTaxCategory {
  code: string
  family: string
  kind: string
  /** Tributo DIAN ('22' = bolsas plásticas). */
  dianCode?: string | null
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
  /** D-13: derivado de `taxPreview.source` UNCLASSIFIED; solo para avisar (nunca va al input de la venta). */
  unclassifiedTax?: boolean
}

/**
 * Campos efectivos desde el `taxPreview` del producto (GraphQL ProductFood).
 * @param product producto con `taxPreview { code included source }`.
 * @returns código e "incluido" efectivos (null si no hay vista previa) y el flag D-13 sin clasificar.
 */
export const effectiveTaxFields = (
  product: { taxPreview?: { code?: string | null; included?: boolean | null; source?: string | null } | null } | null | undefined
): { effectiveTaxCode: string | null; effectiveTaxIncluded: boolean | null; unclassifiedTax: boolean } => ({
  effectiveTaxCode: product?.taxPreview?.code ?? null,
  effectiveTaxIncluded: product?.taxPreview?.included ?? null,
  unclassifiedTax: isUnclassifiedTax(product)
})

/** Tributo DIAN del impuesto de bolsas plásticas (art. 512-15 ET: solo lo recauda el responsable de IVA). */
const BAG_DIAN_CODE = '22'

/**
 * C1: responsable de IVA efectivo (misma regla que `isVatResponsible` del back): el valor que envía el
 * back o, si no llega, derivado del régimen (solo NO_RESPONSABLE_IVA → no responsable).
 * @param profile perfil fiscal de la tienda.
 * @returns true si la tienda recauda IVA.
 */
export const isVatResponsible = (profile: Pick<LineTaxProfile, 'regime' | 'vatResponsible'>): boolean =>
  typeof profile.vatResponsible === 'boolean' ? profile.vatResponsible : profile.regime !== 'NO_RESPONSABLE_IVA'

// '' o espacios = sin código (igual que blankToNull del back).
const blankToNull = (code: string | null | undefined): string | null =>
  typeof code === 'string' && code.trim() ? code.trim() : null

/**
 * Impuesto efectivo de una línea del POS (misma regla que
 * front-back-server/src/modules/taxes/domain/resolve-line-tax.ts):
 * - `taxEnabled` false → null (nada cambia).
 * - Código = producto ?? efectivo del back (`taxPreview`: categoría → actividad de la categoría → tienda)
 *   ?? default de la tienda; sin ninguno → NO_GRAVADO (R5.09, igual que register-sale del back).
 * - No responsable de IVA (C1: valor del back o régimen) → la familia IVA y el impuesto de bolsas
 *   (tributo DIAN 22) pasan a NO_GRAVADO.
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
  if (!isVatResponsible(profile) && (category.family === 'IVA' || category.dianCode === BAG_DIAN_CODE)) {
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

/**
 * D-13 (RT-03-04): la línea se vende como NO_GRAVADO por falta de clasificación (el back marca
 * `taxPreview.source` UNCLASSIFIED). Solo para avisar en el POS; nunca bloquea la venta.
 * La línea del carrito guarda solo el flag derivado `unclassifiedTax` (effectiveTaxFields); el input
 * de la mutación es una proyección explícita (toSaleLineInput) y no lo envía.
 * @param product producto con `taxPreview { source }`.
 * @returns true si el impuesto efectivo es el NO_GRAVADO sin clasificar.
 */
export const isUnclassifiedTax = (
  product: { taxPreview?: { source?: string | null } | null } | null | undefined
): boolean => product?.taxPreview?.source === 'UNCLASSIFIED'
