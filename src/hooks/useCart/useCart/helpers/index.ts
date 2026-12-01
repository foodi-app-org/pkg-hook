import { moneyNumber, productMinor } from 'exact-cart-totals'

import { filterKeyObject } from '../../../../utils'
import { findSelectionError } from '../../../../utils/optionalSelection'

const filters = ['__typename']

type SubItem = { check: boolean; [key: string]: any }
type DataOptionalItem = {
  ExtProductFoodsSubOptionalAll?: SubItem[]
  [key: string]: any
}

export const filterDataOptional = (dataOptional: DataOptionalItem[]): DataOptionalItem[] => {
  if (!Array.isArray(dataOptional)) {
    throw new TypeError('Input data is not an array')
  }

  try {
    const filteredDataOptional = dataOptional.map((item: DataOptionalItem) => {
      const checkedSubOptions = item?.ExtProductFoodsSubOptionalAll?.filter((subItem: SubItem) => subItem.check === true);
      const ExtProductFoodsSubOptionalAll = checkedSubOptions?.map((subItemsOptional: SubItem) => {
        return {
          ...filterKeyObject(subItemsOptional, filters, false),
          check: subItemsOptional.check
        } as SubItem
      });
      return {
        ...filterKeyObject(item, filters, false),
        ExtProductFoodsSubOptionalAll
      }
    }).filter((item) => Array.isArray(item.ExtProductFoodsSubOptionalAll) && item.ExtProductFoodsSubOptionalAll.length > 0);
    return filteredDataOptional
  } catch (error) {
    if (error instanceof Error) {
      console.error('An error occurred while filtering data:', error.message)
    } else {
      console.error('An unknown error occurred while filtering data:', error)
    }
    return []
  }
}

/**
 *
 * @param filteredDataOptional
 * @returns boolean
 */
export function validateRequirements(filteredDataOptional: DataOptionalItem[]): boolean {
  // true = hay un error (mantiene el contrato previo de la función).
  return findSelectionError(filteredDataOptional as never) !== null
}

type ExtraItem = { exState: number; quantity: number; [key: string]: any }

/**
 *
 * @param dataExtra
 * @returns boolean
 */
export function validateExtraProducts(dataExtra: ExtraItem[]): boolean {
  const requiredItems = dataExtra.filter((item: ExtraItem) => { return item.exState === 1 })

  if (requiredItems.length > 0) {
    const hasSelectedRequiredProduct = requiredItems.some((item: ExtraItem) => { return item.quantity > 0 })
    return hasSelectedRequiredProduct
  }

  return true
}

export const filterExtra = (dataExtra: ExtraItem[]): ExtraItem[] => {
  if (!Array.isArray(dataExtra)) {
    throw new TypeError('Input data is not an array')
  }
  const dataExtraFiltered = dataExtra.filter((extra: ExtraItem) => extra.quantity !== 0)
    .map((extra: ExtraItem) => {
      return {
        ...filterKeyObject(extra, filters, false),
        exState: extra.exState,
        quantity: extra.quantity
      } as ExtraItem
    });
  return dataExtraFiltered
}

/**
 * R9.09 (MON-3): precio × cantidad exacto con el motor (sin float); HALF_UP al centavo.
 * @param price precio unitario (número o decimal canónico).
 * @param quantity cantidad entera no negativa.
 * @returns importe de la línea, o null si el precio (no numérico, negativo, no finito) o la cantidad no son válidos.
 */
export const exactLineAmount = (price: unknown, quantity: number): number | null => {
  try { return moneyNumber(productMinor(price, quantity, 'half-up', 'cart.line')) } catch { return null }
}

const blankPrice = (value: unknown): boolean => value === null || value === undefined || value === ''

/**
 * H11: precio de la línea o de sus extras no representable (texto, negativo, no finito, fracción de centavo
 * tras HALF_UP imposible) → mensaje con el nombre; '' si todo es válido. Vacío no se valida (sin precio).
 * @param line producto con su precio, cantidad y extras seleccionados.
 * @param line.name nombre del producto.
 * @param line.price precio unitario.
 * @param line.quantity cantidad.
 * @param line.extras extras seleccionados.
 * @returns motivo de bloqueo o ''.
 */
export const cartLinePriceIssue = (line: {
  name?: unknown
  price?: unknown
  quantity: number
  extras?: readonly { extraName?: unknown; extraPrice?: unknown; quantity?: unknown }[]
}): string => {
  if (!blankPrice(line.price) && exactLineAmount(line.price, line.quantity) === null) {
    return `El precio de "${String(line.name ?? 'el producto')}" no es válido.`
  }
  for (const extra of line.extras ?? []) {
    if (!blankPrice(extra.extraPrice) && exactLineAmount(extra.extraPrice, Number(extra.quantity ?? 1)) === null) {
      return `El precio del adicional "${String(extra.extraName ?? 'sin nombre')}" no es válido.`
    }
  }
  return ''
}
