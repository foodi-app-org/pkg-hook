import { useMutation, useQuery } from '@apollo/client'

import {
  ARCHIVE_THIRD_PARTY,
  CREATE_THIRD_PARTY,
  GET_THIRD_PARTIES,
  GET_THIRD_PARTY,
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
  role?: ThirdPartyRole | null
  status?: ThirdPartyStatus | null
  limit?: number
  offset?: number
  skip?: boolean
}

/**
 * Listado paginado de terceros (por defecto activos).
 * @param root0
 * @param root0.search
 * @param root0.role
 * @param root0.status
 * @param root0.limit
 * @param root0.offset
 * @param root0.skip
 */
export const useThirdParties = ({ search = '', role = null, status = 'ACTIVE', limit = 50, offset = 0, skip = false }: UseThirdPartiesArgs = {}) => {
  const { data, loading, error, refetch } = useQuery(GET_THIRD_PARTIES, {
    variables: { search: search.trim() || null, role, status, limit, offset },
    fetchPolicy: 'cache-and-network',
    skip
  })
  const page = data?.thirdParties
  return {
    items: (page?.items ?? EMPTY_LIST) as ThirdParty[],
    total: Number(page?.total ?? 0),
    errorCode: page?.success === false ? String(page.code) : null,
    errorMessage: page?.success === false ? String(page.message) : (error?.message ?? null),
    loading,
    refetch
  }
}

export const useThirdParty = (id?: string | null) => {
  const { data, loading, refetch } = useQuery(GET_THIRD_PARTY, { variables: { id }, skip: !id, fetchPolicy: 'cache-and-network' })
  const profiles = useQuery(GET_THIRD_PARTY_TAX_PROFILES, { variables: { thirdPartyId: id }, skip: !id, fetchPolicy: 'cache-and-network' })
  return {
    thirdParty: (data?.thirdParty?.thirdParty ?? null) as ThirdParty | null,
    profiles: (profiles.data?.thirdPartyTaxProfiles?.profiles ?? EMPTY_LIST) as ThirdPartyTaxProfile[],
    loading: loading || profiles.loading,
    refetch: async () => { await Promise.all([refetch(), profiles.refetch()]) }
  }
}

/** Mutaciones del maestro de terceros. Cada función devuelve { success, message, code, ... } del backend. */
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
    updateThirdParty: async (id: string, input: ThirdPartyInput) =>
      (await update({ variables: { id, input: toThirdPartyInput(input) } })).data?.updateThirdParty as ThirdPartyResult & { thirdParty: ThirdParty | null },
    archiveThirdParty: async (id: string) => (await archive({ variables: { id } })).data?.archiveThirdParty as ThirdPartyResult,
    restoreThirdParty: async (id: string) => (await restore({ variables: { id } })).data?.restoreThirdParty as ThirdPartyResult,
    scheduleTaxProfile: async (thirdPartyId: string, input: ThirdPartyTaxFlags & { validFrom: string, reason: string }) =>
      (await schedule({ variables: { thirdPartyId, input: { ...toFlags(input), validFrom: input.validFrom, reason: input.reason } } })).data?.scheduleThirdPartyTaxProfile as ThirdPartyResult & { profiles: ThirdPartyTaxProfile[] },
    saving: createState.loading || updateState.loading || archiveState.loading || restoreState.loading || scheduleState.loading
  }
}
