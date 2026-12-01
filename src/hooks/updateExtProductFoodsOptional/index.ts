import { useMutation } from '@apollo/client'

import { updateCacheMod } from '../../utils'
import {
  GET_EXTRAS_PRODUCT_FOOD_OPTIONAL,
  UPDATE_EXTRAS_PRODUCT_FOOD_OPTIONAL
} from '../useProductsFood/queriesStore'

interface UpdateExtProductFoodsOptionalProps {
  sendNotification?: (notification: {
    description: string
    title: string
    backgroundColor: 'success' | 'error'
  }) => void
}

export const useUpdateExtProductFoodsOptional = ({
  sendNotification
}: UpdateExtProductFoodsOptionalProps = {}) => {
  const [updateExtProductOptional] = useMutation(
    UPDATE_EXTRAS_PRODUCT_FOOD_OPTIONAL
  )

  const handleUpdateExtProduct = async ({
    pId,
    code,
    opExPid,
    OptionalProName,
    required,
    numbersOptionalOnly,
    numbersOptionalMin
  }: {
    pId: string
    code: string
    opExPid: string
    OptionalProName?: string
    required?: boolean | number
    numbersOptionalOnly?: number | string
    /** Mínimo a elegir; si se omite, el backend lo deriva de `required`. */
    numbersOptionalMin?: number | string
  }) => {
    try {
      const { data } = await updateExtProductOptional({
        variables: {
          input: {
            pId,
            code,
            opExPid,
            OptionalProName,
            required,
            numbersOptionalOnly: Number(numbersOptionalOnly),
            ...(numbersOptionalMin !== undefined && numbersOptionalMin !== ''
              ? { numbersOptionalMin: Number(numbersOptionalMin) }
              : {})
          }
        },
        update: (cache, { data }) => {
          const ExtProductFoodsOptionalAll =
            data?.ExtProductFoodsOptionalAll

          if (!ExtProductFoodsOptionalAll) return

          updateCacheMod({
            cache,
            query: GET_EXTRAS_PRODUCT_FOOD_OPTIONAL,
            nameFun: 'ExtProductFoodsOptionalAll',
            dataNew: ExtProductFoodsOptionalAll,
            type: 1
          })
        }
      })

      const response = data?.updateExtProductOptional

      sendNotification?.({
        description: response?.message || (response?.success ? 'Lista guardada.' : 'No fue posible guardar la lista.'),
        title: response?.success ? 'Lista guardada' : 'Error al guardar la lista',
        backgroundColor: response?.success ? 'success' : 'error'
      })

      return data
    } catch (error) {
      sendNotification?.({
        description: error instanceof Error && error.message ? error.message : 'No fue posible guardar la lista.',
        title: 'Error al guardar la lista',
        backgroundColor: 'error'
      })

      throw error
    }
  }

  return {
    handleUpdateExtProduct
  }
}