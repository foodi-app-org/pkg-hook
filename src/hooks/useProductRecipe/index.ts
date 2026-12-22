import { useMutation, useQuery } from '@apollo/client'

import { GET_PRODUCT_RECIPE, REMOVE_PRODUCT_RECIPE, SAVE_PRODUCT_RECIPE } from './queries'

export interface RecipeLine {
  ingredientId: string
  ingredientName: string
  /** Entero en la unidad del insumo (g, ml, unidad). */
  qty: number
  unitCost: string | null
  cost: string | null
}

export interface ProductRecipe {
  id: string
  productId: string
  version: number
  createdAt: string
  /** Costo estimado al promedio vigente; null si algún insumo no tiene costo. */
  cost: string | null
  complete: boolean
  lines: RecipeLine[]
}

export interface RecipeResult { success: boolean, message: string | null, code: string | null, recipe?: ProductRecipe | null }

/**
 * Receta activa de un plato (F13).
 * @param productId - Plato; null omite la consulta.
 * @returns Receta, carga y error.
 */
export function useProductRecipe (productId: string | null) {
  const { data, loading, error } = useQuery<{ productRecipe: ProductRecipe | null }>(GET_PRODUCT_RECIPE, {
    variables: { productId }, skip: !productId, fetchPolicy: 'cache-and-network'
  })
  return { recipe: data?.productRecipe ?? null, loading, error }
}

/**
 * Guardar crea una versión nueva; las ventas pasadas conservan su costo.
 * `expectedVersion` es la versión que vio la persona (0 = sin receta): si otra la cambió, se rechaza con RECIPE_CHANGED.
 * @returns Mutaciones de guardar y quitar la receta.
 */
export function useProductRecipeMutations () {
  const refetchQueries = ['productRecipe']
  const [save, saveState] = useMutation(SAVE_PRODUCT_RECIPE, { refetchQueries })
  const [remove, removeState] = useMutation(REMOVE_PRODUCT_RECIPE, { refetchQueries })
  return {
    saveProductRecipe: async (productId: string, lines: Array<{ ingredientId: string, qty: number }>, expectedVersion?: number): Promise<RecipeResult | undefined> =>
      (await save({ variables: { productId, lines, expectedVersion } })).data?.saveProductRecipe,
    removeProductRecipe: async (productId: string, expectedVersion?: number): Promise<RecipeResult | undefined> =>
      (await remove({ variables: { productId, expectedVersion } })).data?.removeProductRecipe,
    saving: saveState.loading || removeState.loading
  }
}
