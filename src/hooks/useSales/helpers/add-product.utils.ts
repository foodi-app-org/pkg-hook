
import { SalesReducerAction, SalesState } from '../types'

import { isStockInsufficient } from './isStockInsufficient'
import { effectiveTaxFields } from './line-tax.utils'
import { freshMeasureUnit } from './measure-unit.utils'
import { recalculateCounter } from './recalculateCounter.utils'
import { saleLimit, sellableStock } from './sellable-stock.utils'

import type { Product, SendNotificationFn } from 'typesdefs'

interface AddToCartProps {
  state: SalesState
  action: SalesReducerAction
  product: Product | null
  sendNotification?: SendNotificationFn
  sendAlertStock: (stock: number) => void
}

/**
 * Adds a product to the cart with maximum performance.
 * Avoids full array scans and minimizes object cloning.
 * @param {any} state - Current reducer state.
 * @param {any} action - Action containing product data.
 * @returns {any} Updated state.
 */
export const addToCartFunc = ({
  state,
  action,
  product,
  sendNotification = () => { },
  sendAlertStock = () => { }
}: AddToCartProps) => {
  if (!('payload' in action)) {
    // If action does not have payload, return state or handle accordingly
    return state
  }
  const payload = action.payload
  const {
    pId,
    pName,
    getOneTags,
    stock,
    ProDescription,
    ProImage,
    ProPrice,
    ProDescuento
  } = payload

  // Validate basic stock (what is still for sale: on hand − committed to open tabs)
  const sellable = sellableStock(payload)
  if (saleLimit(payload as { manageStock?: unknown }) === 0 && stock !== undefined) {
    sendNotification({
      title: 'Sin stock',
      backgroundColor: 'warning',
      description: Number((payload as { reservedStock?: unknown }).reservedStock ?? 0) > 0
        ? `No hay unidades disponibles: ${Number((payload as { reservedStock?: unknown }).reservedStock)} están comprometidas en pedidos de mesas.`
        : 'Producto sin stock disponible en tu inventario'
    })
    return state
  }

  // PRE-FETCH product references (only ONCE)
  const productExistIndex = state.PRODUCT.findIndex((item: Product) => {return item.pId === pId})
  const productExist = productExistIndex !== -1 ? state.PRODUCT[productExistIndex] : null
  if (!product) return state

  // Check stock handling rules
  const currentQty = productExist?.ProQuantity ?? 0
  if (isStockInsufficient(currentQty, saleLimit(product as { manageStock?: unknown }))) {
    sendAlertStock(sellableStock(product))
    return state
  }

  const isFree = productExist?.free ?? false
  const newQuantity = productExist ? currentQty + 1 : 1

  // Calculate new unit price only once
  const unitPrice = product.ProPrice ?? 0

  // Calculate final price respecting 'free' mode
  const newPrice = isFree ? 0 : newQuantity * unitPrice

  // COMMON STATE UPDATES. The counter is derived from the resulting PRODUCT
  // array in each case (see below), never from a blind +1, so it can never
  // drift out of sync with the real cart.
  const baseState = {
    ...state,
    totalAmount: state.totalAmount + ProPrice,
    startAnimateUp: 'start-animate-up'
  }

  // CASE 1: Product does NOT exist → add it
  if (!productExist) {
    const newProduct = {
      pId,
      pName,
      editing: false,
      getOneTags,
      unitPrice,
      // Sin dato = controlado, igual que `saleLimit` y el servidor.
      manageStock: product.manageStock ?? true,
      ProDescription,
      ProImage,
      ProPrice,
      // Increments are limited by what was sellable when added (server re-validates).
      stock: sellable,
      ProDescuento,
      ProQuantity: 1,
      oldQuantity: 1,
      free: false,
      // Solo para mostrarla en la tarjeta; no interviene en cantidades ni precios.
      ...((product as { measureUnit?: string | null }).measureUnit ? { measureUnit: (product as { measureUnit?: string | null }).measureUnit } : {}),
      // TAX-3: null = hereda de la tienda (se resuelve en useSales con withCartTaxes).
      taxCode: product.taxCode ?? null,
      priceIncludesTax: product.priceIncludesTax ?? null,
      // H1: impuesto efectivo del back (categoría/actividad), que el POS no puede derivar solo.
      ...effectiveTaxFields(product as { taxPreview?: { code?: string | null; included?: boolean | null; source?: string | null } | null })
    }

    const nextProducts = [...state.PRODUCT, newProduct]

    return {
      ...baseState,
      PRODUCT: nextProducts,
      counter: recalculateCounter(nextProducts)
    }
  }

  // CASE 2: Product already exists → update only ONE item
  const newList = [...state.PRODUCT]

  newList[productExistIndex] = {
    ...productExist,
    ...freshMeasureUnit(product),
    genderTags: product.genderTags,
    unitPrice,
    editing: false,
    oldQuantity: newQuantity,
    ProPrice: newPrice,
    ProQuantity: newQuantity,
    free: isFree
  }

  return {
    ...baseState,
    PRODUCT: newList,
    counter: recalculateCounter(newList)
  }
}