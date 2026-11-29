import { ApolloError } from '@apollo/client'

const ROLE_ERROR_MESSAGES: Record<string, string> = {
  UNAUTHENTICATED:
    'Debes iniciar sesión nuevamente.',

  FORBIDDEN:
    'No tienes permisos para realizar esta operación.',

  ROLE_NOT_FOUND:
    'El rol solicitado no existe.',

  ROLE_NAME_ALREADY_EXISTS:
    'Ya existe un rol con este nombre.',

  ROLE_PROTECTED:
    'El rol SUPERADMIN está protegido y no puede modificarse.',

  ROLE_INACTIVE:
    'El rol seleccionado se encuentra inactivo.',

  ROLE_INVALID_PRIORITY:
    'La prioridad proporcionada no es válida.',

  ROLE_INVALID_PERMISSIONS:
    'Los permisos proporcionados no son válidos.',

  ROLE_ALREADY_ASSIGNED:
    'El rol se encuentra asignado a uno o más usuarios.',

  ROLE_INVALID_TENANT:
    'No fue posible identificar el comercio actual.',

  INTERNAL_SERVER_ERROR:
    'Ocurrió un error inesperado. Intenta nuevamente.'
}


export const getRoleErrorMessage = (
  error: unknown
): string => {
  if (error instanceof ApolloError) {
    const graphQLError = error.graphQLErrors?.[0]

    const code = graphQLError?.extensions?.code

    if (
      typeof code === 'string' &&
      ROLE_ERROR_MESSAGES[code]
    ) {
      return ROLE_ERROR_MESSAGES[code]
    }

    if (graphQLError?.message) {
      return graphQLError.message
    }

    if (error.networkError) {
      return 'No fue posible establecer conexión con el servidor.'
    }

    return error.message || 'No fue posible completar la operación.'
  }

  return 'No fue posible completar la operación.'
}
