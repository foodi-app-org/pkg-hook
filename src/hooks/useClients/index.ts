import {
  useQuery,
  useMutation,
  useLazyQuery,
  ApolloError,
  ApolloQueryResult,
  MutationFunction,
  LazyQueryExecFunction
} from '@apollo/client'

import {
  CREATE_CLIENTS,
  DELETE_ONE_CLIENTS,
  EDIT_ONE_CLIENT,
  GET_ALL_CLIENTS,
  GET_ONE_CLIENT,
  SET_CLIENT_STATUS
} from './queries'

import type { SendNotificationFn } from 'typesdefs'

/* ---------- Tipos del contrato GraphQL ---------- */

/** Estados visibles en listados. Los eliminados lógicamente nunca se listan. */
export type ClientStatusFilter = 'active' | 'inactive'

/** Orden soportado por backend. */
export type ClientSort = 'newest' | 'oldest' | 'name'

/** Estados persistidos (clState): 0 inactivo, 1 activo, -1 eliminado. */
export const CLIENT_STATE = {
  INACTIVE: 0,
  ACTIVE: 1,
  DELETED: -1
} as const

type GQLErrorContext = {
  limit?: number
  value?: unknown
  label?: string
  key?: string
  __typename?: string
}

/** Error de campo GraphQL. */
export type GQLError = {
  path?: string
  message?: string
  type?: string
  context?: GQLErrorContext
}

/** Cliente tal como lo entrega el backend. */
export type Client = {
  cliId?: string
  idStore?: string
  idUser?: string | null
  clState?: number
  clientNumber?: string | null
  ClientAddress?: string | null
  gender?: number | null
  ccClient?: string | null
  clientLastName?: string | null
  clientName?: string | null
  default?: boolean | null
  createAt?: string | Date
  updateAt?: string | Date
}

export type ClientPagination = {
  totalRecords?: number
  totalPages?: number
  currentPage?: number
}

export type ClientStatusCounts = {
  active?: number
  inactive?: number
}

/** Resultado de mutaciones de cliente. `code` es estable (VALIDATION, CONFLICT, HAS_HISTORY...). */
export type ClientMutationResult = {
  success?: boolean
  message?: string
  code?: string | null
  data?: Client | null
}

type GetAllClientsResponse = {
  getAllClients?: {
    success?: boolean
    message?: string
    data?: Client[]
    pagination?: ClientPagination | null
    counts?: ClientStatusCounts | null
    errors?: GQLError[] | null
  }
}

export type GetAllClientsVars = {
  search?: string
  status?: ClientStatusFilter
  sort?: ClientSort
  withCounts?: boolean
  fromDate?: string | Date
  toDate?: string | Date
  max?: number
  page?: number
}

type GetOneClientResponse = { getOneClients?: Client | null }
type GetOneClientVars = { cliId?: string }

type CreateClientsResponse = {
  createClients?: {
    success?: boolean
    message?: string
    errors?: GQLError[]
    data?: Client
  }
}
type CreateClientsVars = { input: Record<string, any> }

type EditOneClientResponse = { editOneClient?: ClientMutationResult }
type EditOneClientVars = { input: Record<string, any> }

type SetClientStatusResponse = { setClientStatus?: ClientMutationResult }
type SetClientStatusVars = { cliId: string, clState: number }

type DeleteClientResponse = { deleteClient?: ClientMutationResult }
type DeleteClientVars = { cliId?: string, clState: number }

type BaseHookOptions = {
  sendNotification?: SendNotificationFn
}

export type UseGetClientsOptions = BaseHookOptions & {
  /** Estado del listado. Por defecto `active` (POS y flujos comerciales). */
  status?: ClientStatusFilter
  sort?: ClientSort
  search?: string
  fromDate?: string | Date | null
  toDate?: string | Date | null
  max?: number
  page?: number
  /** Solicita contadores por estado en la misma consulta. */
  withCounts?: boolean
  /** Evita la consulta (p. ej. hasta tener sesión/tienda). */
  skip?: boolean
}

export type ClientListState = {
  loading: boolean
  buttonLoading: boolean
  error?: ApolloError | null
  pagination: ClientPagination | null
  counts: ClientStatusCounts | null
  refetch: (vars?: Partial<GetAllClientsVars>) => Promise<ApolloQueryResult<GetAllClientsResponse>>
}

/** Nombre de operación usado para refrescar todas las variantes del listado tras una mutación. */
const LIST_OPERATION = 'getAllClients'

/* ---------- Hooks ---------- */

/**
 * Variables del listado de clientes. Pura: sin Apollo, testeable.
 * Vacíos se omiten para no crear claves de caché distintas por valores equivalentes.
 * @param root0
 * @param root0.status
 * @param root0.sort
 * @param root0.search
 * @param root0.fromDate
 * @param root0.toDate
 * @param root0.max
 * @param root0.page
 * @param root0.withCounts
 * @returns Variables GraphQL del listado (sin claves vacías).
 */
export const buildGetAllClientsVariables = ({
  status = 'active',
  sort = 'newest',
  search,
  fromDate,
  toDate,
  max = 100,
  page = 1,
  withCounts = false
}: Omit<UseGetClientsOptions, keyof BaseHookOptions | 'skip'>): GetAllClientsVars => {
  const term = (search ?? '').replace(/\s+/g, ' ').trim()
  return {
    status,
    sort,
    ...(term ? { search: term } : {}),
    ...(fromDate ? { fromDate } : {}),
    ...(toDate ? { toDate } : {}),
    max,
    page,
    withCounts
  }
}

/**
 * Listado de clientes con filtros, orden y paginación resueltos en backend.
 * Cambiar los parámetros vuelve a consultar; no hace falta refetch manual.
 * @param root0
 * @param root0.status
 * @param root0.sort
 * @param root0.search
 * @param root0.fromDate
 * @param root0.toDate
 * @param root0.max
 * @param root0.page
 * @param root0.withCounts
 * @param root0.skip
 * @param root0.sendNotification
 * @returns [clients, { loading, buttonLoading, error, pagination, counts, refetch }]
 */
export const useGetClients = ({
  status = 'active',
  sort = 'newest',
  search,
  fromDate,
  toDate,
  max = 100,
  page = 1,
  withCounts = false,
  skip = false,
  sendNotification = () => {}
}: UseGetClientsOptions = {}): [Client[], ClientListState] => {
  const variables = buildGetAllClientsVariables({ status, sort, search, fromDate, toDate, max, page, withCounts })

  const { loading, error, data, refetch } = useQuery<GetAllClientsResponse, GetAllClientsVars>(GET_ALL_CLIENTS, {
    variables,
    skip,
    fetchPolicy: 'cache-and-network',
    nextFetchPolicy: 'cache-first',
    onError: () => {
      sendNotification({
        title: 'Error',
        description: 'No fue posible cargar los clientes',
        backgroundColor: 'error'
      })
    }
  })

  const payload = data?.getAllClients
  const clients = payload?.data ?? []

  return [
    clients,
    {
      loading,
      buttonLoading: loading,
      error,
      pagination: payload?.pagination ?? null,
      counts: payload?.counts ?? null,
      refetch: refetch as ClientListState['refetch']
    }
  ]
}

/**
 * Eliminación lógica. Pasar `clState: -1`. Backend rechaza clientes con historial.
 * Refresca listados y contadores.
 * @param root0
 * @param root0.sendNotification
 * @returns [deleteFn, { loading, error }]
 */
export const useDeleteClients = ({
  sendNotification = () => {}
}: BaseHookOptions = {}): [
  MutationFunction<DeleteClientResponse, DeleteClientVars>,
  { loading: boolean; error?: ApolloError | null }
] => {
  const [deleteClient, { loading, error }] = useMutation<DeleteClientResponse, DeleteClientVars>(
    DELETE_ONE_CLIENTS,
    {
      refetchQueries: [LIST_OPERATION],
      awaitRefetchQueries: false,
      onError: (err) => {
        sendNotification({
          title: 'Error',
          description: err.message ?? 'No fue posible eliminar el cliente',
          backgroundColor: 'error'
        })
      }
    }
  )

  return [deleteClient, { loading, error }]
}

/**
 * Activa (`clState: 1`) o desactiva (`clState: 0`) un cliente sin eliminar su historial.
 * Refresca listados y contadores.
 * @param root0
 * @param root0.sendNotification
 * @returns [setStatusFn, { loading, error }]
 */
export const useSetClientStatus = ({
  sendNotification = () => {}
}: BaseHookOptions = {}): [
  MutationFunction<SetClientStatusResponse, SetClientStatusVars>,
  { loading: boolean; error?: ApolloError | null }
] => {
  const [setClientStatus, { loading, error }] = useMutation<SetClientStatusResponse, SetClientStatusVars>(
    SET_CLIENT_STATUS,
    {
      refetchQueries: [LIST_OPERATION],
      awaitRefetchQueries: false,
      onError: (err) => {
        sendNotification({
          title: 'Error',
          description: err.message ?? 'No fue posible cambiar el estado del cliente',
          backgroundColor: 'error'
        })
      }
    }
  )

  return [setClientStatus, { loading, error }]
}

/**
 * Crea un cliente.
 * @param root0
 * @param root0.sendNotification
 * @returns [createFn, { loading, error }]
 */
export const useCreateClient = ({
  sendNotification = () => {}
}: BaseHookOptions = {}): [
  MutationFunction<CreateClientsResponse, CreateClientsVars>,
  { loading: boolean; error?: ApolloError | null }
] => {
  const [createClients, { loading, error }] = useMutation<CreateClientsResponse, CreateClientsVars>(
    CREATE_CLIENTS,
    {
      refetchQueries: [LIST_OPERATION],
      awaitRefetchQueries: false,
      onError: () => {
        sendNotification({
          title: 'Error',
          description: 'No fue posible registrar el cliente',
          backgroundColor: 'error'
        })
      }
    }
  )

  return [createClients, { loading, error }]
}

/**
 * Edita el perfil de un cliente. Pasar `updateAt` conocido en `input` para detectar conflictos.
 * Refresca listados: `Clients` no tiene identidad en la caché, así que la respuesta no actualiza la fila por sí sola
 * y la siguiente edición enviaría un `updateAt` viejo.
 * @param root0
 * @param root0.sendNotification
 * @returns [editFn, { loading, error, data }]
 */
export const useEditClient = ({
  sendNotification = () => {}
}: BaseHookOptions = {}): [
  MutationFunction<EditOneClientResponse, EditOneClientVars>,
  { loading: boolean; error?: ApolloError | null; data?: EditOneClientResponse | null }
] => {
  const [editOneClient, { loading, error, data }] = useMutation<EditOneClientResponse, EditOneClientVars>(
    EDIT_ONE_CLIENT,
    {
      refetchQueries: [LIST_OPERATION],
      awaitRefetchQueries: false,
      onError: (err) => {
        sendNotification({
          title: 'Error',
          description: err.message ?? 'No fue posible editar el cliente',
          backgroundColor: 'error'
        })
      }
    }
  )

  return [editOneClient, { loading, error, data }]
}

/**
 * Consulta lazy de un cliente en cualquier estado.
 * @param root0
 * @param root0.sendNotification
 * @returns [getOneFn, { loading, error, data }]
 */
export const useGetOneClient = ({
  sendNotification = () => {}
}: BaseHookOptions = {}): [
  LazyQueryExecFunction<GetOneClientResponse, GetOneClientVars>,
  { loading: boolean; error?: ApolloError | null; data?: GetOneClientResponse | null }
] => {
  const [getOneClients, { data, loading, error }] = useLazyQuery<GetOneClientResponse, GetOneClientVars>(
    GET_ONE_CLIENT,
    {
      fetchPolicy: 'network-only',
      onError: (err) => {
        sendNotification({
          title: 'Error',
          description: err.message ?? 'No fue posible cargar el cliente',
          backgroundColor: 'error'
        })
      }
    }
  )

  return [getOneClients, { loading, error, data }]
}
