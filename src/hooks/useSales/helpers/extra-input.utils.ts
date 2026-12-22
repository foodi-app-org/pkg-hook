import { filterSelectedOptionals, type SelectableOptionalGroup } from './selected-optionals.utils'

/**
 * Fields accepted by the backend `ExtProductFoodInput`
 * (front-back-server/src/modules/shopping/interfaces/graphql/schema.gql).
 * The cart keeps the catalog row of each extra, which carries read-only fields
 * (reservedStock, availableStock, __typename…) that GraphQL rejects as unknown
 * input fields, blocking the whole sale. Only these keys are sent.
 */
export const EXTRA_INPUT_FIELDS = [
  'pId', 'exPid', 'exState', 'extraName', 'extraPrice', 'state',
  'createdAt', 'updatedAt', 'quantity', 'newExtraPrice', 'manageStock', 'stock'
] as const

/** Fields of `ExtProductFoodOptionalInput` (same schema.gql). */
export const OPTIONAL_INPUT_FIELDS = [
  'pId', 'opExPid', 'OptionalProName', 'state', 'code', 'numbersOptionalOnly',
  'numbersOptionalMin', 'createdAt', 'required', 'updatedAt'
] as const

/** Fields of `ExtProductFoodSubOptionalInput` (same schema.gql). */
export const SUB_OPTIONAL_INPUT_FIELDS = [
  'pId', 'opExPid', 'idStore', 'opSubExPid', 'OptionalSubProName', 'exCodeOptionExtra',
  'exCode', 'state', 'createdAt', 'updatedAt', 'check'
] as const

const pick = (source: Record<string, unknown>, fields: readonly string[]): Record<string, unknown> => {
  const out: Record<string, unknown> = {}
  for (const field of fields) {
    if (source?.[field] !== undefined) out[field] = source[field]
  }
  return out
}

/**
 * Projects a selected optional group onto `ExtProductFoodOptionalInput`,
 * including its selected sub-options.
 * @param group optional group as stored in the cart.
 * @returns object with only input fields.
 */
export const toOptionalInput = (group: Record<string, unknown>): Record<string, unknown> => {
  const subs = Array.isArray(group?.ExtProductFoodsSubOptionalAll) ? group.ExtProductFoodsSubOptionalAll as Array<Record<string, unknown>> : []
  return { ...pick(group, OPTIONAL_INPUT_FIELDS), ExtProductFoodsSubOptionalAll: subs.map(sub => pick(sub, SUB_OPTIONAL_INPUT_FIELDS)) }
}

/**
 * Projects a cart extra onto the `ExtProductFoodInput` contract.
 * @param extra extra as stored in the cart (catalog row + selection).
 * @returns object with only the input fields present in `extra`.
 */
export const toExtraInput = (extra: Record<string, unknown>): Record<string, unknown> => pick(extra, EXTRA_INPUT_FIELDS)

/**
 * Projects a cart line onto the `registerSalesStore` product input. Explicit fields only: the cart
 * keeps local-only state (effectiveTaxCode, D-13 unclassifiedTax, stock…) that the strict input rejects.
 * @param product line as stored in the cart.
 * @returns line input without refCodePid/id (added by the caller).
 */
export interface SaleCartLine {
  pId?: unknown
  ProQuantity?: unknown
  comment?: string | null
  dataExtra?: ReadonlyArray<Record<string, unknown>> | null
  dataOptional?: readonly SelectableOptionalGroup[] | null
  ProPrice?: unknown
  free?: boolean | null
  /** Origen elegido para la línea; sin él, el servidor toma las unidades más antiguas. */
  stockOrigin?: string | null
}

export const toSaleLineInput = (product: SaleCartLine): Record<string, unknown> => ({
  pId: product.pId,
  cantProducts: Number.parseInt(String(product?.ProQuantity ?? 0)),
  comments: product?.comment ?? '',
  // Only complementos the customer actually selected (quantity >= 1): unselected extras have
  // quantity null/0 and the backend validator rejects the whole sale.
  dataExtra: (Array.isArray(product?.dataExtra) ? product.dataExtra : [])
    .filter(extra => Number(extra?.quantity) >= 1)
    .map(({ ...rest }) => ({ ...rest })),
  // Re-filter at the payload boundary, including restored cookies/pending orders.
  dataOptional: filterSelectedOptionals(product?.dataOptional),
  // Real unit price; `free` tells the backend it is a courtesy (reducer already set ProPrice 0).
  ProPrice: product.ProPrice,
  free: Boolean(product?.free),
  // Solo cuando alguien eligió: un servidor sin existencias por origen rechazaría el campo.
  ...(product?.stockOrigin ? { stockOrigin: product.stockOrigin } : {})
})
