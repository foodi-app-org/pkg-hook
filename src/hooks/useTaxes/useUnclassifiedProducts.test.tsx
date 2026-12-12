import { MockedProvider } from '@apollo/client/testing'
import { renderHook, waitFor } from '@testing-library/react'
import React from 'react'

import { GET_UNCLASSIFIED_PRODUCTS, useUnclassifiedProducts } from './index'

describe('useUnclassifiedProducts (R4.01)', () => {
  const mock = {
    request: { query: GET_UNCLASSIFIED_PRODUCTS, variables: { page: 1, max: 5 } },
    result: {
      data: {
        unclassifiedProducts: {
          __typename: 'UnclassifiedProductsPage',
          total: 3,
          page: 1,
          max: 5,
          inheritedTaxCode: 'INC_8',
          taxEnabled: false,
          products: [{ __typename: 'ProductFood', pId: 'p1', pName: 'Arepa' }]
        }
      }
    }
  }
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <MockedProvider mocks={[mock]} addTypename={true}>{children}</MockedProvider>
  )

  it('expone el conteo y el código heredado', async () => {
    const { result } = renderHook(() => useUnclassifiedProducts(), { wrapper })
    await waitFor(() => expect(result.current.unclassified).not.toBeNull())
    expect(result.current.unclassified).toMatchObject({ total: 3, inheritedTaxCode: 'INC_8' })
  })

  it('skip no consulta', () => {
    const { result } = renderHook(() => useUnclassifiedProducts({ skip: true }), { wrapper })
    expect(result.current.unclassified).toBeNull()
    expect(result.current.loading).toBe(false)
  })
})
