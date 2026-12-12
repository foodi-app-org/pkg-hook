interface GraphQLFailure {
  message?: string
  extensions?: { code?: unknown }
}

interface ApolloFailure {
  graphQLErrors?: readonly GraphQLFailure[]
  networkError?: { result?: { errors?: readonly GraphQLFailure[] } }
}

/**
 * Tells whether the server rejected a field because its schema predates it.
 * @param field - Field the query asked for.
 * @param errors - GraphQL errors of the response.
 * @returns True for a validation error that names the missing field.
 */
function missingOperatorField (
  field: 'saleAttendant' | 'actorEmployeeName',
  errors: readonly GraphQLFailure[] = []
): boolean {
  return errors.some(error => error.extensions?.code === 'GRAPHQL_VALIDATION_FAILED' &&
    error.message?.includes(`Cannot query field "${field}"`) === true)
}

/**
 * Collects GraphQL errors whether Apollo reports them as `graphQLErrors` or inside a network error.
 * @param error - Value thrown by the client.
 * @returns Every GraphQL error found.
 */
function operatorErrors (error: unknown): readonly GraphQLFailure[] {
  if (typeof error !== 'object' || error === null) return []
  const failure = error as ApolloFailure
  const networkErrors = failure.networkError?.result?.errors

  return [...(Array.isArray(failure.graphQLErrors) ? failure.graphQLErrors : []), ...(Array.isArray(networkErrors) ? networkErrors : [])]
}

/**
 * Returns the data of a response, refusing to turn a failure without data into an empty result.
 * @param response - Response read with `errorPolicy: 'all'`.
 * @param response.data - Data returned by the server, if any.
 * @param response.errors - GraphQL errors returned alongside it.
 * @returns The data, possibly partial.
 */
function settle<T> (response: { data?: T, errors?: readonly GraphQLFailure[] }): T | undefined {
  // Con errorPolicy 'all' un fallo sin datos no puede confundirse con «sin operadores».
  if ((response.data === null || response.data === undefined) && response.errors !== undefined && response.errors.length > 0) {
    throw new Error(response.errors[0]?.message ?? 'GRAPHQL_ERROR')
  }

  return response.data
}

/**
 * Reads order operators against the newest schema the server understands, falling back to older ones.
 * @param query - Runs the operator query for a schema level.
 * @returns Data of the first level the server accepts.
 */
export async function readOrderOperatorSchema<T> (
  query: (schema: 'administrative' | 'named' | 'legacy') => Promise<{ data?: T, errors?: readonly GraphQLFailure[] }>
): Promise<T | undefined> {
  const read = async (schema: 'administrative' | 'named') => {
    try {
      return await query(schema)
    } catch (error) {
      const errors = operatorErrors(error)
      if (missingOperatorField('saleAttendant', errors) || missingOperatorField('actorEmployeeName', errors)) {
        return { data: undefined, errors }
      }
      throw error
    }
  }
  let response = await read('administrative')
  if (missingOperatorField('saleAttendant', response.errors) && !missingOperatorField('actorEmployeeName', response.errors)) {
    response = await read('named')
  }
  if (missingOperatorField('actorEmployeeName', response.errors)) return settle(await query('legacy'))

  return settle(response)
}
