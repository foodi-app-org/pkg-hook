import { print } from 'graphql'

import { GET_ALL_CATEGORIES_WITH_PRODUCT } from '../useCatWithProduct/queries'
import { TABLE_FLOOR } from '../useTableSessions/queries'

import { FIND_PRODUCT_BY_BARCODE, GET_ALL_PRODUCT_STORE, GET_ONE_PRODUCTS_FOOD, UPDATE_PRODUCT_FOOD } from './queriesStore'

it('el alta devuelve los datos con que el formulario compara tras un reintento', () => {
  const document = print(UPDATE_PRODUCT_FOOD)
  for (const field of ['replayed', 'pName', 'ProPrice', 'ProDescuento', 'ProDescription', 'ProDelivery', 'ProBarCode', 'carProId', 'taxCode', 'priceIncludesTax', 'supplyType', 'measureUnit']) {
    expect(document).toMatch(new RegExp(`\\b${field}\\b`))
  }
})

it.each([
  ['listado', GET_ALL_PRODUCT_STORE], ['detalle', GET_ONE_PRODUCTS_FOOD], ['código de barras', FIND_PRODUCT_BY_BARCODE],
  ['por categorías', GET_ALL_CATEGORIES_WITH_PRODUCT], ['mesas', TABLE_FLOOR]
])('la consulta de %s trae la unidad de medida', (_name, document) => {
  expect(print(document)).toMatch(/\bmeasureUnit\b/)
})
