import { print } from 'graphql'

import { UPDATE_PRODUCT_FOOD } from './queriesStore'

it('el alta devuelve los datos con que el formulario compara tras un reintento', () => {
  const document = print(UPDATE_PRODUCT_FOOD)
  for (const field of ['replayed', 'pName', 'ProPrice', 'ProDescuento', 'ProDescription', 'ProDelivery', 'ProBarCode', 'carProId', 'taxCode', 'priceIncludesTax', 'supplyType']) {
    expect(document).toMatch(new RegExp(`\\b${field}\\b`))
  }
})
