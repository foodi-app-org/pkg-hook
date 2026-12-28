import { useMutation } from '@apollo/client'


import { updateCacheMod } from '../../utils'
import { GET_EXTRAS_PRODUCT_FOOD_OPTIONAL } from '../useRemoveExtraProductFoodsOptional/queries'

import { DELETE_CAT_EXTRA_SUB_OPTIONAL_PRODUCTS } from './queries'

import type { AlertBoxType, SetAlertBoxFn } from 'typesdefs'

interface UseDeleteSubProductOptionalProps {
  setAlertBox?: SetAlertBoxFn
}
interface RemoveSubProductOptionalParams {
  state: number
  opSubExPid: string
}

const FAILED_MESSAGE = 'No se pudo eliminar la opción. Intenta de nuevo.'

export const useDeleteSubProductOptional = ({ setAlertBox = () => { } } : UseDeleteSubProductOptionalProps = {}) => {
  const [DeleteExtFoodSubsOptional, {
    loading,
    error,
    called
  }] = useMutation(DELETE_CAT_EXTRA_SUB_OPTIONAL_PRODUCTS)

  const handleRemoveSubProductOptional = ({ state, opSubExPid }: RemoveSubProductOptionalParams) => {
    DeleteExtFoodSubsOptional({
      variables: {
        state,
        opSubExPid
      },
      update: (cache, { data }) => {
        if (data && data.ExtProductFoodsOptionalAll) {
          updateCacheMod({
            cache,
            query: GET_EXTRAS_PRODUCT_FOOD_OPTIONAL,
            nameFun: 'ExtProductFoodsOptionalAll',
            dataNew: data.ExtProductFoodsOptionalAll,
            type: 3 // Set the correct type value as required by your logic
          })
        }
      }
    }).then(res => {
      const result = res?.data?.DeleteExtFoodSubsOptional
      const done = result?.success === true

      // With errorPolicy 'all' a rejection arrives resolved, without data.
      return setAlertBox({
        message: result?.message ?? FAILED_MESSAGE,
        type: done ? ('success' as AlertBoxType) : ('error' as AlertBoxType)
      })
    }).catch(() => setAlertBox({ message: FAILED_MESSAGE, type: ('error' as AlertBoxType) }))
  }
  return [DeleteExtFoodSubsOptional, handleRemoveSubProductOptional, { loading, error, called }]
}
