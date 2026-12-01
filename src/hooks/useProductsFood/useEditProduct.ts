import { useApolloClient, useMutation } from '@apollo/client'

import { EDIT_PRODUCT } from './queriesStore'

import type { SendNotificationFn } from 'typesdefs'

interface UseEditProductOptions {
  sendNotification?: SendNotificationFn
}
export const useEditProduct = ({
  sendNotification = (args?: any) => {
    return args 
  }
}: UseEditProductOptions = {}) => {
  const client = useApolloClient()
  const [editProductFoods, { loading, error }] = useMutation(EDIT_PRODUCT, {
    onCompleted: (data) => {
      const { editProductFoods } = data
      const {
        success,
        message,
        errors
      } = editProductFoods || {
        success: false,
        message: '',
        errors: []
      }
      if (errors && errors.length > 0) {
        for (const error of errors) {
          sendNotification({
            title: 'Error',
            description: `${error.message}`,
            backgroundColor: 'error'
          })
        }
      }
      if (success) {
        // R9.08: el catálogo cacheado (impuesto/precio del producto) no sobrevive a la edición; el POS lo relee.
        try { for (const fieldName of ['productFoodsAll', 'productFoodsOne']) client.cache.evict({ id: 'ROOT_QUERY', fieldName }); client.cache.gc() } catch { /* cache is not authoritative */ }
        sendNotification({
          title: 'Éxito',
          description: `${message}`,
          backgroundColor: 'success'
        })
      }
    },
    onError: (error) => {
      sendNotification({
        title: 'Error',
        description: error.message,
        backgroundColor: 'error'
      })
    }
  })

  return [editProductFoods, { loading, error }]
}
