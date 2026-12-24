import { REMOVE_ROLES_MUTATION } from './queries'
import { useRoleMutation } from './useRoleMutation'

import type {
  RemoveRolesResponse,
  RemoveRolesVars,
  RoleHookOptions,
  RoleMutationResponse
} from './types'


/**
 * Logically removes multiple roles.
 * @param root0
 * @param root0.sendNotification
 * @param root0.notifySuccess
 * @returns Función para quitar roles y su estado.
 */
export const useRemoveRoles = ({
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
    RemoveRolesResponse,
    RemoveRolesVars,
    RoleMutationResponse
  >({
    mutation: REMOVE_ROLES_MUTATION,
    select: data => data.removeRoles,
    successMessage: 'Roles desactivados correctamente.',
    errorMessage: 'No fue posible eliminar los roles.',
    sendNotification,
    notifySuccess
  })

  const removeRolesHandler = async ({
    roleIds
  }: RemoveRolesVars): Promise<RoleMutationResponse> => {
    const response = await execute({
      variables: {
        roleIds
      }
    })

    return response.data!.removeRoles
  }

  return [
    removeRolesHandler,
    {
      loading,
      error,
      data,
      result: payload,
      affectedCount: payload?.affectedCount ?? 0
    }
  ] as const
}
