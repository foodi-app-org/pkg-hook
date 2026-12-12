import { expect } from '@jest/globals'


import { REGISTER_SALE_WITH_DELIVERY } from '../../useDeliveryCheckout/queries'
import { REGISTER_SALE_WITH_CASH } from '../cash-sale.mutation'
import { CREATE_SHOPPING_CARD_TO_USER_STORE } from '../queries'

import { calculateCashCheckout } from './cash-checkout.utils'
import { buildPaymentAttempt, paymentVariables } from './cash-sale-attempt'

import type { DocumentNode, OperationDefinitionNode } from 'graphql'

const op = (doc: DocumentNode) => doc.definitions.find((d): d is OperationDefinitionNode => d.kind === 'OperationDefinition')!
const declared = (doc: DocumentNode) => op(doc).variableDefinitions?.map(v => v.variable.name.value) ?? []
const argument = (doc: DocumentNode, name: string) => {
  const field = op(doc).selectionSet.selections.find(s => s.kind === 'Field' && s.name.value === 'registerSalesStore')
  const arg = field?.kind === 'Field' ? field.arguments?.find(a => a.name.value === name) : undefined
  return arg?.value.kind === 'Variable' ? arg.value.name.value : null
}

// Los tres documentos con los que useSales registra una venta POS.
const SALE_DOCUMENTS = { CREATE_SHOPPING_CARD_TO_USER_STORE, REGISTER_SALE_WITH_DELIVERY, REGISTER_SALE_WITH_CASH }

describe('TIP-1: todos los documentos de venta POS declaran y usan tip', () => {
  it.each(Object.entries(SALE_DOCUMENTS))('%s', (_name, doc) => {
    expect(declared(doc)).toContain('tip')
    expect(argument(doc, 'tip')).toBe('tip')
    const def = op(doc).variableDefinitions?.find(v => v.variable.name.value === 'tip')
    expect(def?.type.kind === 'NamedType' && def.type.name.value).toBe('Float')
  })
})

describe('TIP-1: flujo de caja controlada con propina (caso 9 en efectivo)', () => {
  it('las variables enviadas están declaradas, tip 10.000 y el pago cubre 118.000', () => {
    const checkout = calculateCashCheckout({ kind: 'cash', subtotal: 108000, delivery: 0, tip: 10000, receivedText: '120000', hasItems: true })
    expect(checkout).toMatchObject({ total: 118000, change: 2000, canSubmit: true })
    const marker = buildPaymentAttempt({ reference: 'T-9', storeId: 's', actorId: 'a', sessionId: 'cs', payId: 'cash', kind: 'CASH', total: checkout.total, received: checkout.received, change: checkout.change })
    const variables = {
      input: [], pCodeRef: 'T-9', change: checkout.change, valueDelivery: checkout.delivery, tip: checkout.tip,
      delivery: {}, expectedCheckoutTotal: '118000.00', payId: 'cash', pickUp: 1, shoppingCartRefCode: 'REF',
      discount: { type: 'PERCENT', value: 0 }, totalProductsPrice: 108000, ...paymentVariables(marker)
    }
    // GraphQL descarta en silencio una variable no declarada: el back recibiría tip=0.
    for (const key of Object.keys(variables)) expect(declared(REGISTER_SALE_WITH_CASH)).toContain(key)
    expect(variables).toMatchObject({ tip: 10000, totalProductsPrice: 108000 })
    expect(variables.paymentInput).toMatchObject({ amountApplied: '118000.00', cashTendered: '120000.00', expectedChange: '2000.00' })
  })
})
