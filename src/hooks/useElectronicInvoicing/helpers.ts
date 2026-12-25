import type { FiscalDocument, FiscalIntent, FiscalParty, FiscalSaleState } from './types'
import type { ApolloError } from '@apollo/client'

/** Documentos por página de la bandeja. */
export const FISCAL_PAGE_SIZE = 20
/** Mientras algo está en curso se vuelve a consultar; el envío a la DIAN tarda segundos y el reintento, minutos. */
export const FISCAL_POLL_MS = 5_000
/** Los avisos globales cambian despacio: basta con consultarlos cada pocos minutos. */
export const FISCAL_ATTENTION_POLL_MS = 5 * 60_000

/**
 * Un servidor anterior no conoce la consulta: no hay facturación electrónica que mostrar ni nada que reintentar.
 * El rechazo puede llegar como error GraphQL o en el cuerpo de una respuesta 400.
 * @param error error de la consulta.
 * @returns verdadero si el servidor no tiene el campo.
 */
export const isFiscalModuleMissing = (error: unknown): boolean => {
  const { message, graphQLErrors, networkError } = (error ?? {}) as Partial<ApolloError>
  const body = (networkError as { result?: { errors?: Array<{ message?: string }> } } | null | undefined)?.result?.errors
  return [message, ...(graphQLErrors ?? []).map(item => item.message), ...(Array.isArray(body) ? body : []).map(item => item.message)]
    .some(text => /Cannot query field/i.test(text ?? ''))
}

/**
 * El documento aún puede cambiar sin que nadie intervenga.
 * @param document documento expedido.
 * @returns verdadero mientras la DIAN no haya respondido de forma definitiva.
 */
export const isFiscalDocumentInFlight = (document: Pick<FiscalDocument, 'status'>): boolean =>
  document.status === 'READY' || document.status === 'SENDING' || document.status === 'UNCERTAIN'

/**
 * Indica si conviene volver a consultar el estado de la venta. Con el módulo apagado lo pendiente espera
 * a una persona, así que no se consulta por ello.
 * @param state estado fiscal de la venta.
 * @returns verdadero si hay una expedición o un envío en curso.
 */
export const isFiscalSaleInFlight = (state: FiscalSaleState | null | undefined): boolean => {
  if (!state) return false
  const pending = (intent: FiscalIntent | null): boolean => intent?.status === 'PENDING'
  return state.documents.some(isFiscalDocumentInFlight) || (state.enabled && (pending(state.intent) || state.adjustments.some(pending)))
}

/**
 * Datos admitidos por `FiscalPartyInput`: descarta `__typename` y campos de lectura, y normaliza los vacíos.
 * @param party datos fiscales tal como los edita la pantalla o los devuelve el servidor.
 * @returns entrada lista para enviar.
 */
export const toFiscalPartyInput = (party: FiscalParty): FiscalParty => {
  const text = (value?: string | null): string | null => value?.trim() || null
  return {
    person: party.person,
    documentCode: party.documentCode,
    documentNumber: party.documentNumber.trim(),
    verificationDigit: text(party.verificationDigit),
    legalName: party.legalName.trim(),
    tradeName: text(party.tradeName),
    responsibilities: [...party.responsibilities],
    taxScheme: party.taxScheme,
    economicActivity: text(party.economicActivity),
    email: text(party.email),
    phone: text(party.phone),
    address: party.address
      ? {
          municipalityCode: party.address.municipalityCode,
          municipality: party.address.municipality,
          department: party.address.department,
          postalCode: text(party.address.postalCode),
          line: party.address.line.trim()
        }
      : null
  }
}
