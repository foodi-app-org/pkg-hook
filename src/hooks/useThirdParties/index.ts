import { useMutation, useQuery } from '@apollo/client'
import { useEffect, useMemo, useRef } from 'react'

import {
  ARCHIVE_THIRD_PARTY,
  CREATE_THIRD_PARTY,
  GET_THIRD_PARTIES,
  GET_THIRD_PARTY_DIRECTORY,
  GET_THIRD_PARTY,
  GET_SUPPLIER_PRODUCT_COUNTS,
  GET_THIRD_PARTY_TAX_PROFILES,
  RESTORE_THIRD_PARTY,
  SCHEDULE_THIRD_PARTY_TAX_PROFILE,
  UPDATE_THIRD_PARTY
} from './queries'

/** Referencia estable: `?? []` crearía un arreglo nuevo por render y dispararía efectos en bucle. */
const EMPTY_LIST: never[] = []

export type ThirdPartyKind = 'NATURAL' | 'JURIDICA'
export type ThirdPartyDocType = 'NIT' | 'CC' | 'CE' | 'TI' | 'PAS' | 'PEP' | 'PPT' | 'DIE' | 'NIT_EXT'
export type ThirdPartyStatus = 'ACTIVE' | 'ARCHIVED'
export type ThirdPartyRole = 'SUPPLIER' | 'CUSTOMER'

export const THIRD_PARTY_DOC_TYPES: ReadonlyArray<{ value: ThirdPartyDocType, label: string }> = [
  { value: 'NIT', label: 'NIT' },
  { value: 'CC', label: 'Cédula de ciudadanía' },
  { value: 'CE', label: 'Cédula de extranjería' },
  { value: 'TI', label: 'Tarjeta de identidad' },
  { value: 'PAS', label: 'Pasaporte' },
  { value: 'PEP', label: 'Permiso especial de permanencia' },
  { value: 'PPT', label: 'Permiso por protección temporal' },
  { value: 'DIE', label: 'Documento de identificación extranjero' },
  { value: 'NIT_EXT', label: 'NIT de otro país' }
]

export interface ThirdPartyTaxFlags {
  vatResponsible: boolean
  incResponsible: boolean
  largeTaxpayer: boolean
  selfWithholder: boolean
  simpleRegime: boolean
  invoicingObligation: boolean
}

export interface ThirdPartyTaxProfile extends ThirdPartyTaxFlags {
  id: string
  validFrom: string
  validTo: string | null
  actorId: string
  reason: string
  createdAt: string
}

export interface ThirdPartyInput {
  kind: ThirdPartyKind
  docType: ThirdPartyDocType
  docNumber: string
  dv?: string | null
  name: string
  tradeName?: string | null
  email?: string | null
  phone?: string | null
  address?: string | null
  municipalityCode?: string | null
  contactName?: string | null
  paymentTermDays?: number | null
  isSupplier: boolean
  isCustomer: boolean
  notes?: string | null
}

export interface ThirdParty extends Required<Omit<ThirdPartyInput, 'paymentTermDays'>> {
  id: string
  paymentTermDays: number
  status: ThirdPartyStatus
  createdAt: string
  updatedAt: string
  currentProfile: ThirdPartyTaxProfile | null
}

export interface ThirdPartyResult {
  success: boolean
  message: string | null
  code: string | null
}

export const NO_TAX_RESPONSIBILITIES: ThirdPartyTaxFlags = {
  vatResponsible: false, incResponsible: false, largeTaxpayer: false, selfWithholder: false, simpleRegime: false, invoicingObligation: false
}

/**
 * Campos que acepta ThirdPartyInput: nunca reenviar campos de lectura (lección RT-08-01).
 * @param value
 * @returns Datos admitidos por `ThirdPartyInput`.
 */
export const toThirdPartyInput = (value: ThirdPartyInput): ThirdPartyInput => ({
  kind: value.kind,
  docType: value.docType,
  docNumber: value.docNumber,
  dv: value.dv ?? null,
  name: value.name,
  tradeName: value.tradeName ?? null,
  email: value.email ?? null,
  phone: value.phone ?? null,
  address: value.address ?? null,
  municipalityCode: value.municipalityCode ?? null,
  contactName: value.contactName ?? null,
  paymentTermDays: value.paymentTermDays ?? 0,
  isSupplier: value.isSupplier,
  isCustomer: value.isCustomer,
  notes: value.notes ?? null
})

const toFlags = (value: ThirdPartyTaxFlags): ThirdPartyTaxFlags => ({
  vatResponsible: value.vatResponsible,
  incResponsible: value.incResponsible,
  largeTaxpayer: value.largeTaxpayer,
  selfWithholder: value.selfWithholder,
  simpleRegime: value.simpleRegime,
  invoicingObligation: value.invoicingObligation
})

export interface UseThirdPartiesArgs {
  search?: string
  paymentTerm?: 'CASH' | 'CREDIT' | null
  taxFlag?: keyof ThirdPartyTaxFlags | 'notVatResponsible' | null
  sortBy?: 'displayName' | 'name' | 'docNumber' | 'paymentTermDays'
  sortDirection?: 'ASC' | 'DESC'
  role?: ThirdPartyRole | null
  status?: ThirdPartyStatus | null
  limit?: number
  offset?: number
  skip?: boolean
}

/**
 * Paginación en servidor. Los filtros comerciales y el orden activan el directorio con conteos.
 * @param options Criterios de la página solicitada
 * @returns Terceros, conteos y estado de la consulta.
 */
export const useThirdParties = (options: UseThirdPartiesArgs = {}) => {
  const { search = '', role = null, status = 'ACTIVE', limit = 50, offset = 0, skip = false,
    paymentTerm, taxFlag, sortBy, sortDirection } = options
  const directory = Boolean(sortBy || sortDirection || paymentTerm || taxFlag)
  const term = search.trim().replace(/\s+/g, ' ') || null
  const variables = useMemo(() => ({
    search: term, role, status, limit, offset,
    ...(directory ? { paymentTerm, taxFlag, sortBy, sortDirection } : {})
  }), [directory, term, role, status, limit, offset, paymentTerm, taxFlag, sortBy, sortDirection])

  // No compartir una solicitud cancelable entre dos instancias de la pantalla. El enlace
  // HTTP ya aborta al desmontar. Al cambiar variables Apollo puede conservar la suscripción.
  const request = useMemo(() => directory && !skip ? { variables, controller: new AbortController() } : null, [directory, skip, variables])
  const previous = useRef(request)
  useEffect(() => {
    if (previous.current !== request) previous.current?.controller.abort()
    previous.current = request
  }, [request])

  const { data, previousData, loading, error, refetch } = useQuery(directory ? GET_THIRD_PARTY_DIRECTORY : GET_THIRD_PARTIES, {
    variables,
    context: request ? { queryDeduplication: false, fetchOptions: { signal: request.controller.signal } } : undefined,
    // No acumular en ROOT_QUERY una entrada por término de búsqueda o filtro.
    fetchPolicy: directory ? (term || taxFlag || paymentTerm ? 'no-cache' : 'network-only') : 'cache-and-network',
    notifyOnNetworkStatusChange: directory,
    skip
  })
  const page = data?.thirdParties
  const lastPage = directory && loading && !skip ? previousData?.thirdParties : null
  return {
    items: (page?.items ?? EMPTY_LIST) as ThirdParty[],
    previousItems: (lastPage?.items ?? EMPTY_LIST) as ThirdParty[],
    total: Number(page?.total ?? 0),
    activeTotal: (page?.activeTotal ?? lastPage?.activeTotal ?? null) as number | null,
    archivedTotal: (page?.archivedTotal ?? lastPage?.archivedTotal ?? null) as number | null,
    errorCode: page?.success === false ? String(page.code) : null,
    errorMessage: page?.success === false ? String(page.message ?? 'No se pudieron cargar los proveedores') : (error?.message ?? null),
    loading,
    refetch
  }
}

/**
 * Cantidad de artículos asociados por proveedor a partir de la respuesta GraphQL. Los proveedores
 * sin fila no aparecen: «sin dato» no se confunde con 0.
 * @param data respuesta de `supplierProductCounts`
 * @returns mapa id de proveedor → cantidad
 */
export const toSupplierProductCounts = (
  data: { supplierProductCounts?: { items?: Array<{ thirdPartyId: string, total: number }> | null } | null } | null | undefined
): Map<string, number> => new Map((data?.supplierProductCounts?.items ?? EMPTY_LIST).map(row => [row.thirdPartyId, Number(row.total)]))

/**
 * Artículos asociados a cada proveedor visible en un buscador: una sola consulta agrupada en el servidor.
 * @param thirdPartyIds proveedores de la página visible (máximo 200)
 * @param skip omite la consulta
 * @returns mapa de conteos y estado
 */
export const useSupplierProductCounts = (thirdPartyIds: string[], skip = false) => {
  const ids = [...new Set(thirdPartyIds)].sort()
  const { data, loading } = useQuery(GET_SUPPLIER_PRODUCT_COUNTS, {
    variables: { thirdPartyIds: ids },
    skip: skip || ids.length === 0,
    fetchPolicy: 'cache-first'
  })
  return { counts: toSupplierProductCounts(data), loading }
}

export const useThirdPartyTaxProfiles = (id?: string | null) => {
  const { data, loading, refetch, error } = useQuery(GET_THIRD_PARTY_TAX_PROFILES, {
    variables: { thirdPartyId: id }, skip: !id, fetchPolicy: 'cache-and-network'
  })
  const result = data?.thirdPartyTaxProfiles
  return {
    profiles: (result?.profiles ?? EMPTY_LIST) as ThirdPartyTaxProfile[],
    errorMessage: result?.success === false ? String(result.message ?? 'No se pudo cargar el historial') : (error?.message ?? null),
    loading,
    refetch
  }
}

export const useThirdParty = (id?: string | null) => {
  const { data, loading, refetch } = useQuery(GET_THIRD_PARTY, { variables: { id }, skip: !id, fetchPolicy: 'cache-and-network' })
  const profiles = useThirdPartyTaxProfiles(id)
  return {
    thirdParty: (data?.thirdParty?.thirdParty ?? null) as ThirdParty | null,
    profiles: profiles.profiles,
    loading: loading || profiles.loading,
    refetch: async () => { await Promise.all([refetch(), profiles.refetch()]) }
  }
}

/**
 * Mutaciones del maestro de terceros. Cada función devuelve { success, message, code, ... } del backend.
 * @returns Mutaciones y su estado.
 */
export const useThirdPartyMutations = () => {
  const refetchQueries = ['thirdParties']
  const [create, createState] = useMutation(CREATE_THIRD_PARTY, { refetchQueries })
  const [update, updateState] = useMutation(UPDATE_THIRD_PARTY, { refetchQueries })
  const [archive, archiveState] = useMutation(ARCHIVE_THIRD_PARTY, { refetchQueries })
  const [restore, restoreState] = useMutation(RESTORE_THIRD_PARTY, { refetchQueries })
  const [schedule, scheduleState] = useMutation(SCHEDULE_THIRD_PARTY_TAX_PROFILE, { refetchQueries: [...refetchQueries, 'thirdParty', 'thirdPartyTaxProfiles'] })
  return {
    createThirdParty: async (input: ThirdPartyInput, profile?: ThirdPartyTaxFlags & { validFrom?: string | null }) =>
      (await create({ variables: { input: toThirdPartyInput(input), profile: profile ? { ...toFlags(profile), validFrom: profile.validFrom ?? null } : null } })).data?.createThirdParty as ThirdPartyResult & { thirdParty: ThirdParty | null },
    /**
     * `expectedUpdatedAt`: versión que vio quien edita; si otra persona lo cambió, el servidor responde THIRD_PARTY_CHANGED.
     * @param id Tercero.
     * @param input Datos nuevos.
     * @param expectedUpdatedAt Versión que vio quien edita.
     * @returns Resultado del servidor.
     */
    updateThirdParty: async (id: string, input: ThirdPartyInput, expectedUpdatedAt?: string | null) =>
      (await update({ variables: { id, input: toThirdPartyInput(input), expectedUpdatedAt } })).data?.updateThirdParty as ThirdPartyResult & { thirdParty: ThirdParty | null },
    /**
     * Con asuntos abiertos responde THIRD_PARTY_HAS_PENDING y su detalle; `confirmPending` archiva de todas formas.
     * @param id Tercero.
     * @param confirmPending Archiva aunque haya pendientes.
     * @returns Resultado del servidor.
     */
    archiveThirdParty: async (id: string, confirmPending = false) => (await archive({ variables: { id, confirmPending } })).data?.archiveThirdParty as ThirdPartyResult,
    restoreThirdParty: async (id: string) => (await restore({ variables: { id } })).data?.restoreThirdParty as ThirdPartyResult,
    /**
     * `correctsVersionId`: corrige la última versión (si ninguna factura la usó) en lugar de programar otra.
     * @param thirdPartyId Tercero.
     * @param input Perfil tributario y vigencia.
     * @param correctsVersionId Versión que se corrige.
     * @returns Resultado del servidor.
     */
    scheduleTaxProfile: async (thirdPartyId: string, input: ThirdPartyTaxFlags & { validFrom: string, reason: string }, correctsVersionId?: string | null) =>
      (await schedule({ variables: { thirdPartyId, input: { ...toFlags(input), validFrom: input.validFrom, reason: input.reason }, correctsVersionId } })).data?.scheduleThirdPartyTaxProfile as ThirdPartyResult & { profiles: ThirdPartyTaxProfile[] },
    saving: createState.loading || updateState.loading || archiveState.loading || restoreState.loading || scheduleState.loading
  }
}
