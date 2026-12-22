import { gql } from '@apollo/client'

export const DELETE_EXTRA_PRODUCTS = gql`
  mutation  deleteExtraProduct($id: ID, $state: Int, $confirmOpenAccounts: Boolean){
    deleteExtraProduct(id: $id, state: $state, confirmOpenAccounts: $confirmOpenAccounts){
      success,
      message
      errors { type message }
  }
}
`
export const EDIT_EXTRA_PRODUCT_FOODS = gql`
  mutation EditExtraProductFoods($exPid: ID, $state: Int, $extraName: String, $extraPrice: Float, $manageStock: Boolean, $stock: Int, $expectedName: String, $expectedPrice: Float, $expectedStock: Int) {
    editExtraProductFoods(exPid: $exPid, state: $state, extraName: $extraName, extraPrice: $extraPrice, manageStock: $manageStock, stock: $stock, expectedName: $expectedName, expectedPrice: $expectedPrice, expectedStock: $expectedStock) {
      success
      message
      errors {
        type
        message
      }
    }
  }
`
