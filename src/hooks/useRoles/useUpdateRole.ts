import { UPDATE_ROLE_MUTATION } from './queries'
import { useRoleMutation } from './useRoleMutation'

import type {
  RoleHookOptions,
  RoleMutationResponse,
  UpdateRoleResponse,
  UpdateRoleVars,
  UseUpdateRoleReturn
} from './types'


export const useUpdateRole = ({
  sendNotification,
  notifySuccess = false
}: RoleHookOptions = {}): UseUpdateRoleReturn => {
  const {
    execute,
    loading,
    error,
    payload
  } = useRoleMutation<
    UpdateRoleResponse,
    UpdateRoleVars,
    RoleMutationResponse
  >({
    mutation: UPDATE_ROLE_MUTATION,
    select: data => data.updateRoleMutation,
    successMessage: 'Rol actualizado correctamente.',
    errorMessage: 'No fue posible actualizar el rol.',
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
