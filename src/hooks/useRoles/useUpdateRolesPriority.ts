import { UPDATE_ROLES_PRIORITY } from './queries'
import { useRoleMutation } from './useRoleMutation'

import type {
  RoleHookOptions,
  RoleMutationResponse,
  RolePriority,
  UpdateRolesPriorityResponse,
  UpdateRolesPriorityVars
} from './types'


export const useUpdateRolesPriority = ({
  sendNotification,
  notifySuccess = false
}: RoleHookOptions = {}) => {
  const {
    execute,
    data,
    payload,
    loading,
    error
  } = useRoleMutation<
    UpdateRolesPriorityResponse,
    UpdateRolesPriorityVars,
    RoleMutationResponse
  >({
    mutation: UPDATE_ROLES_PRIORITY,
    select: data => data.updateRolesPriority,
    successMessage: 'Prioridades actualizadas correctamente.',
    errorMessage: 'No fue posible actualizar las prioridades.',
    sendNotification,
    notifySuccess
  })

  const handleUpdateRolesPriority = async (
    roles: RolePriority[]
  ) => {
    return execute({
      variables: {
        roles
      }
    })
  }

  return [
    handleUpdateRolesPriority,
    {
      data,
      loading,
      error,
      result: payload,
      affectedCount: payload?.affectedCount ?? 0
    }
  ] as const
}
