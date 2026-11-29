import {
  ApolloError,
  useMutation
} from '@apollo/client'
import { useState } from 'react'


import { getRoleErrorMessage } from './notification.helpers'
import {
  RoleHookOptions,
  RoleMutationResponse
} from './types'

import type {
  MutationFunction,
  OperationVariables
} from '@apollo/client'
import type { DocumentNode } from 'graphql'



interface UseRoleMutationOptions<
  TData,
  TResult extends RoleMutationResponse
> extends RoleHookOptions {
  mutation: DocumentNode
  select: (data: TData) => TResult | null | undefined
  successMessage: string
  errorMessage: string
}


export const useRoleMutation = <
  TData,
  TVariables extends OperationVariables,
  TResult extends RoleMutationResponse
>({
  mutation,
  select,
  successMessage,
  errorMessage,
  sendNotification,
  notifySuccess = false
}: UseRoleMutationOptions<TData, TResult>) => {
  const [localError, setLocalError] = useState<ApolloError>()

  const [mutate, mutationState] = useMutation<
    TData,
    TVariables
  >(mutation, {
    errorPolicy: 'none',
    fetchPolicy: 'no-cache',

    /**
     * Refresh active role queries after mutations.
     */
    refetchQueries: [
      'getRoles',
      'getRole'
    ],

    awaitRefetchQueries: false
  })

  const execute: MutationFunction<
    TData,
    TVariables
  > = async options => {
    setLocalError(undefined)

    try {
      const response = await mutate({
        ...options,
        errorPolicy: 'none'
      })

      if (response.errors?.length) {
        throw new ApolloError({
          graphQLErrors: [...response.errors]
        })
      }

      const result = response.data
        ? select(response.data)
        : null

      if (!result || result.success !== true) {
        const validationError = result?.errors
          ?.find(item => item?.message)

        throw new ApolloError({
          errorMessage:
            validationError?.message ||
            result?.message ||
            errorMessage
        })
      }

      if (notifySuccess) {
        sendNotification?.({
          title: 'Operación exitosa',
          description: result.message || successMessage,
          backgroundColor: 'success'
        })
      }

      return response
    } catch (error: unknown) {
      const normalizedError = error instanceof ApolloError
        ? error
        : new ApolloError({
            errorMessage
          })

      setLocalError(normalizedError)

      sendNotification?.({
        title: 'Error',
        description: getRoleErrorMessage(normalizedError),
        backgroundColor: 'error'
      })

      throw normalizedError
    }
  }

  const payload = mutationState.data
    ? select(mutationState.data) ?? null
    : null

  return {
    execute,
    loading: mutationState.loading,
    error: localError ?? mutationState.error,
    data: mutationState.data ?? null,
    payload,
    reset: () => {
      setLocalError(undefined)
      mutationState.reset()
    }
  }
}
