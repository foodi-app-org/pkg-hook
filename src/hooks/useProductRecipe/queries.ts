import { gql } from '@apollo/client'

const RECIPE_FIELDS = 'id productId version createdAt cost complete lines { ingredientId ingredientName qty unitCost cost }'

export const GET_PRODUCT_RECIPE = gql`
  query productRecipe($productId: ID!) { productRecipe(productId: $productId) { ${RECIPE_FIELDS} } }
`

export const SAVE_PRODUCT_RECIPE = gql`
  mutation saveProductRecipe($productId: ID!, $lines: [RecipeLineInput!]!, $expectedVersion: Int) {
    saveProductRecipe(productId: $productId, lines: $lines, expectedVersion: $expectedVersion) { success message code recipe { ${RECIPE_FIELDS} } }
  }
`

export const REMOVE_PRODUCT_RECIPE = gql`
  mutation removeProductRecipe($productId: ID!, $expectedVersion: Int) { removeProductRecipe(productId: $productId, expectedVersion: $expectedVersion) { success message code } }
`
