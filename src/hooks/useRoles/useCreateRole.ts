import { CREATE_ROLE_MUTATION } from './queries'
import { useRoleMutation } from './useRoleMutation'

import type {
  CreateRoleResponse,
  CreateRoleVars,
  RoleMutationResponse,
  UseCreateRoleParams,
  UseCreateRoleReturn
} from './types'



export const useCreateRole = ({
  sendNotification,
  notifySuccess = false
}: UseCreateRoleParams = {}): UseCreateRoleReturn => {
  const {
    execute,
    loading,
    error,
    payload
  } = useRoleMutation<
    CreateRoleResponse,
    CreateRoleVars,
    RoleMutationResponse
  >({
    mutation: CREATE_ROLE_MUTATION,
    select: data => data.createRoleMutation,
    successMessage: 'Rol creado correctamente.',
    errorMessage: 'No fue posible crear el rol.',
    sendNotification,
    notifySuccess
  })

  return [
    execute,
    {
      loading,
      error,
      data: payload
    }
  ]
}
