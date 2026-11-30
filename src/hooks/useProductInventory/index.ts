import { gql, useQuery } from '@apollo/client'

export const PRODUCT_INVENTORY_DETAIL = gql`
  query productInventoryDetail($pId: ID!, $limit: Int) {
    productStockMovements(pId: $pId, limit: $limit) { id kind label delta reason createdAt }
    inventoryCommitments(unitType: "PRODUCT", unitId: $pId) { reservationId tableId tableName sessionId outstanding createdAt }
  }
`

export interface ProductStockMovement {
  id: string
  kind: 'ENTRY' | 'SALE' | 'REFUND' | 'ADJUST' | 'OTHER'
  label: string
  delta: number
  reason: string | null
  createdAt: string
}

export interface ProductCommitment {
  reservationId: string
  tableId: string
  tableName: string | null
  sessionId: string
  outstanding: number
  createdAt: string
}

/**
 * Inventory detail of a product for its detail screen: latest kardex movements and
 * the open table tabs holding units of it. Skipped when the product does not manage
 * stock (nothing to show) or there is no product.
 * @param root0 - Options.
 * @param root0.pId - Product id.
 * @param root0.skip - Skip the request.
 * @param root0.limit - Movements to load (default 8).
 * @returns Movements, commitments, loading and refetch.
 */
export const useProductInventory = ({ pId, skip = false, limit = 8 }: { pId?: string | null; skip?: boolean; limit?: number }) => {
  const { data, loading, error, refetch } = useQuery<{ productStockMovements: ProductStockMovement[]; inventoryCommitments: ProductCommitment[] }>(
    PRODUCT_INVENTORY_DETAIL,
    { variables: { pId: pId ?? '', limit }, skip: skip || !pId, fetchPolicy: 'cache-and-network' }
  )

  return {
    movements: data?.productStockMovements ?? [],
    commitments: (data?.inventoryCommitments ?? []).filter(item => item.outstanding > 0),
    loading: loading && !data,
    error,
    refetch
  }
}
