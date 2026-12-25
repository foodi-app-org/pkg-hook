import { useQuery } from '@apollo/client'

import { SEARCH_MUNICIPALITIES } from './queries'

/** Municipio de Colombia; `code` es el DIVIPOLA de 5 dígitos que espera `ThirdPartyInput.municipalityCode`. */
export interface Municipality {
  code: string
  name: string
  department: string
}

const EMPTY: Municipality[] = []
export const MUNICIPALITY_SEARCH_MIN_LENGTH = 2

/**
 * Busca municipios por nombre (sin tildes ni mayúsculas). No consulta con menos de 2 caracteres.
 * @param search Texto buscado.
 * @param limit Máximo de resultados.
 * @returns Municipios encontrados y estado de la consulta.
 */
export function useMunicipalitySearch (search: string, limit = 12): { municipalities: Municipality[], loading: boolean, error: boolean } {
  const text = search.trim()
  const { data, loading, error } = useQuery<{ searchMunicipalities: Municipality[] }>(SEARCH_MUNICIPALITIES, {
    variables: { search: text, limit },
    skip: text.length < MUNICIPALITY_SEARCH_MIN_LENGTH,
    fetchPolicy: 'cache-first'
  })
  return { municipalities: data?.searchMunicipalities ?? EMPTY, loading, error: Boolean(error) }
}

/**
 * Resuelve el nombre de un municipio guardado por su código DIVIPOLA (p. ej. al editar un tercero).
 * @param code Código DIVIPOLA.
 * @returns Municipio encontrado y estado de la consulta.
 */
export function useMunicipality (code: string | null | undefined): { municipality: Municipality | null, loading: boolean, error: boolean, refetch: () => Promise<unknown> } {
  const value = (code ?? '').trim()
  const { data, loading, error, refetch } = useQuery<{ searchMunicipalities: Municipality[] }>(SEARCH_MUNICIPALITIES, {
    variables: { code: value },
    skip: !/^\d{5}$/.test(value),
    fetchPolicy: 'cache-first',
    notifyOnNetworkStatusChange: true
  })
  return { municipality: data?.searchMunicipalities?.[0] ?? null, loading, error: Boolean(error), refetch }
}
