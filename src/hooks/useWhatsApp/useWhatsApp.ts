import { useQuery, useQueryClient, useMutation } from '@tanstack/react-query'
import QRCode from 'qrcode'

import { whatsappService, type WhatsAppSessionDetail } from './services/whatsapp.service'

export interface WhatsAppStatusResponse extends WhatsAppSessionDetail {
  status: string
  connected: boolean
  campaignRunning?: boolean
  [key: string]: unknown
}

interface UseWhatsAppStatusOptions {
  /** Polling interval; pass a longer one while live updates are connected. */
  pollIntervalMs?: number | false
}

export interface WhatsAppQRResponse {
  status: string
  qr?: string
  dataUrl?: string
  message?: string
  [key: string]: unknown
}

interface UseWhatsAppQROptions {
  enabled?: boolean
}

type UnknownRecord = Record<string, unknown>

const STATUS_POLL_INTERVAL = 3000
const QR_POLL_INTERVAL = 3000
const WHATSAPP_ICON_PATH = 'M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.347-.347.52-.52.174-.174.232-.298.347-.497.115-.198.058-.371-.026-.52-.086-.148-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z'

export const whatsappKeys = {
  all: ['whatsapp'] as const,
  qr: () => [...whatsappKeys.all, 'qr'] as const,
  status: () => [...whatsappKeys.all, 'status'] as const,
}

/**
 * Indica si el valor es un objeto simple.
 * @param value Valor recibido.
 * @returns `true` si es un objeto.
 */
function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * Extrae los datos útiles de la respuesta de WhatsApp.
 * @param response Respuesta del servicio.
 * @returns Datos de WhatsApp.
 */
function unwrapApiPayload(response: unknown): UnknownRecord {
  if (!isRecord(response)) {
    throw new Error('El servidor de WhatsApp devolvió una respuesta inválida.')
  }

  const hasWhatsAppFields =
    'qr' in response ||
    'dataUrl' in response ||
    'connected' in response ||
    typeof response.status === 'string'

  if (hasWhatsAppFields) return response
  if (isRecord(response.data)) return unwrapApiPayload(response.data)

  return response
}

/**
 * Normaliza el estado de la sesión.
 * @param value Estado recibido.
 * @returns Estado en minúsculas, o `unknown`.
 */
function normalizeStatus(value?: string): string {
  return value?.trim().toLowerCase() ?? 'unknown'
}

/**
 * Estados terminales de QR: dejan de generar solicitudes periódicas.
 * @param value Estado de la sesión.
 * @returns `true` si la sesión está establecida.
 */
export function isSessionEstablishedStatus(value?: string): boolean {
  return ['authenticated', 'ready', 'connected'].includes(normalizeStatus(value))
}

/**
 * Solo ready/connected permiten enviar mensajes.
 * @param value Estado de la sesión.
 * @returns `true` si se pueden enviar mensajes.
 */
export function isReadyStatus(value?: string): boolean {
  return ['ready', 'connected'].includes(normalizeStatus(value))
}

/**
 * Indica si el estado corresponde a una sesión activa.
 * @param status Estado de WhatsApp.
 * @returns `true` si hay sesión.
 */
export function statusHasSession(status?: WhatsAppStatusResponse): boolean {
  if (!status) return false

  const normalized = normalizeStatus(status.status)
  if (normalized === 'authenticated' || isReadyStatus(normalized)) return true

  // Un estado explícito desconectado prevalece sobre un `connected` obsoleto.
  if (['disconnected', 'qr_pending', 'closed', 'close', 'logout'].includes(normalized)) {
    return false
  }

  return status.connected === true
}

/**
 * Detecta el tipo de imagen por su contenido.
 * @param base64 Imagen en base64.
 * @returns Tipo MIME, si se reconoce.
 */
function getImageMimeType(base64: string): string | undefined {
  if (base64.startsWith('iVBORw0KGgo')) return 'image/png'
  if (base64.startsWith('/9j/')) return 'image/jpeg'
  if (base64.startsWith('R0lGOD')) return 'image/gif'
  if (base64.startsWith('UklGR')) return 'image/webp'
  if (base64.startsWith('PHN2Zy')) return 'image/svg+xml'
  return undefined
}

/**
 * Convierte el valor en una fuente de imagen utilizable.
 * @param value Data URL, URL o base64.
 * @param allowHttpUrl Admite URL HTTP.
 * @returns Fuente de la imagen, si es válida.
 */
function resolveImageSource(value: string, allowHttpUrl = false): string | undefined {
  if (/^data:image\//i.test(value)) return value
  if (allowHttpUrl && /^https?:\/\//i.test(value)) return value

  const mimeType = getImageMimeType(value)
  return mimeType ? `data:${mimeType};base64,${value}` : undefined
}

/**
 * Normaliza la respuesta del código QR.
 * @param response Respuesta del servicio.
 * @returns QR normalizado.
 */
async function normalizeWhatsAppQR(response: unknown): Promise<WhatsAppQRResponse> {
  const payload = unwrapApiPayload(response)
  const qr = typeof payload.qr === 'string' ? payload.qr.trim() : ''
  const providedDataUrl = typeof payload.dataUrl === 'string' ? payload.dataUrl.trim() : ''
  const status = normalizeStatus(typeof payload.status === 'string' ? payload.status : undefined)

  const existingDataUrl = resolveImageSource(providedDataUrl, true)
  const qrImage = resolveImageSource(qr, true)

  if (existingDataUrl || qrImage) {
    return {
      ...payload,
      status,
      qr: qr || undefined,
      dataUrl: existingDataUrl ?? qrImage,
    }
  }

  if (!qr) {
    return { ...payload, status, qr: undefined, dataUrl: undefined }
  }

  try {
    const svg = await QRCode.toString(qr, {
      type: 'svg',
      width: 280,
      margin: 4,
      errorCorrectionLevel: 'H',
      color: { dark: '#111827', light: '#FFFFFF' },
    })

    const logo = `
      <circle cx="50%" cy="50%" r="10%" fill="#fff" shape-rendering="geometricPrecision"/>
      <svg x="42%" y="42%" width="16%" height="16%" viewBox="0 0 24 24" shape-rendering="geometricPrecision">
        <path fill="#000" d="${WHATSAPP_ICON_PATH}"/>
      </svg>`
    const dataUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg.replace('</svg>', `${logo}</svg>`))}`

    return { ...payload, status, qr, dataUrl }
  } catch {
    throw new Error('No se pudo generar la imagen del código QR de WhatsApp.')
  }
}

/**
 * Consulta el estado de WhatsApp y lo normaliza.
 * @returns Estado normalizado.
 */
async function getNormalizedWhatsAppStatus(): Promise<WhatsAppStatusResponse> {
  const payload = unwrapApiPayload(await whatsappService.getStatus())
  const status = normalizeStatus(typeof payload.status === 'string' ? payload.status : undefined)

  let connected: boolean
  if (status === 'authenticated') {
    // La autenticación ya ocurrió, pero client.isReady() puede ser false.
    connected = false
  } else if (isReadyStatus(status)) {
    connected = true
  } else if (['disconnected', 'qr_pending', 'closed', 'close', 'logout'].includes(status)) {
    connected = false
  } else {
    connected = payload.connected === true
  }

  return { ...payload, status, connected }
}

/**
 * Consulta periódica del estado de WhatsApp.
 * @param options Opciones de la consulta.
 * @returns Consulta de React Query.
 */
export function useWhatsAppStatus(options: UseWhatsAppStatusOptions = {}) {
  return useQuery<WhatsAppStatusResponse>({
    queryKey: whatsappKeys.status(),
    queryFn: getNormalizedWhatsAppStatus,
    staleTime: 0,
    // Se mantiene para detectar una desconexión real después de estar listo.
    refetchInterval: options.pollIntervalMs ?? STATUS_POLL_INTERVAL,
    refetchOnWindowFocus: true,
    retry: 1,
  })
}

/**
 * Consulta del código QR mientras no haya sesión.
 * @param options Opciones de la consulta.
 * @returns Consulta de React Query.
 */
export function useWhatsAppQR(options: UseWhatsAppQROptions = {}) {
  const queryClient = useQueryClient()
  // La consulta comparte la misma queryKey; React Query deduplica las peticiones.
  const statusQuery = useWhatsAppStatus()
  const enabled = options.enabled ?? true

  const cachedQR = queryClient.getQueryData<WhatsAppQRResponse>(whatsappKeys.qr())
  const qrUpdatedAt = queryClient.getQueryState(whatsappKeys.qr())?.dataUpdatedAt ?? 0
  const statusUpdatedAt = queryClient.getQueryState(whatsappKeys.status())?.dataUpdatedAt ?? 0
  const statusNeedsNewQR =
    Boolean(statusQuery.data) &&
    !statusHasSession(statusQuery.data) &&
    statusUpdatedAt > qrUpdatedAt

  const qrIsTerminal = isSessionEstablishedStatus(cachedQR?.status)
  const shouldEnable =
    enabled &&
    !statusHasSession(statusQuery.data) &&
    (!qrIsTerminal || statusNeedsNewQR)

  return useQuery<WhatsAppQRResponse>({
    queryKey: whatsappKeys.qr(),
    queryFn: async () => {
      const previousQR = queryClient.getQueryData<WhatsAppQRResponse>(whatsappKeys.qr())
      const currentStatus = queryClient.getQueryData<WhatsAppStatusResponse>(whatsappKeys.status())
      const previousQRUpdatedAt = queryClient.getQueryState(whatsappKeys.qr())?.dataUpdatedAt ?? 0
      const currentStatusUpdatedAt = queryClient.getQueryState(whatsappKeys.status())?.dataUpdatedAt ?? 0
      const statusConfirmsLaterDisconnect =
        Boolean(currentStatus) &&
        !statusHasSession(currentStatus) &&
        currentStatusUpdatedAt > previousQRUpdatedAt

      // Defensa también para refetch() manual: no llamar al endpoint si el QR
      // ya reportó authenticated/ready/connected, salvo desconexión posterior.
      if (
        previousQR &&
        isSessionEstablishedStatus(previousQR.status) &&
        !statusConfirmsLaterDisconnect
      ) {
        return previousQR
      }

      if (statusHasSession(currentStatus)) {
        return previousQR ?? {
          status: currentStatus?.status ?? 'authenticated',
          message: 'La sesión ya está establecida; no hace falta solicitar otro QR.',
        }
      }

      return normalizeWhatsAppQR(await whatsappService.getQR())
    },
    enabled: shouldEnable,
    staleTime: 0,
    refetchInterval: (query) => {
      const currentStatus = queryClient.getQueryData<WhatsAppStatusResponse>(whatsappKeys.status())
      const currentQRStatus = query.state.data?.status

      if (!enabled) return false
      if (isSessionEstablishedStatus(currentQRStatus)) return false
      if (statusHasSession(currentStatus)) return false

      return QR_POLL_INTERVAL
    },
    refetchOnWindowFocus: (query) => {
      const currentStatus = queryClient.getQueryData<WhatsAppStatusResponse>(whatsappKeys.status())
      return enabled &&
        !isSessionEstablishedStatus(query.state.data?.status) &&
        !statusHasSession(currentStatus)
    },
    refetchOnReconnect: (query) => {
      const currentStatus = queryClient.getQueryData<WhatsAppStatusResponse>(whatsappKeys.status())
      return enabled &&
        !isSessionEstablishedStatus(query.state.data?.status) &&
        !statusHasSession(currentStatus)
    },
    retry: 1,
  })
}

/**
 * Envío de un mensaje de WhatsApp.
 * @returns Mutación de React Query.
 */
export function useSendWhatsAppMessage() {
  return useMutation({ mutationFn: whatsappService.sendMessage })
}

/**
 * Envío de una campaña de WhatsApp.
 * @returns Mutación de React Query.
 */
export function useSendWhatsAppCampaign() {
  return useMutation({ mutationFn: whatsappService.sendCampaign })
}

/**
 * Inicio explícito de la sesión (reintentar ahora / vincular de nuevo). El
 * estado real llega al refrescar: nunca se asume éxito en el cliente.
 * @returns Mutación de inicio.
 */
export function useStartWhatsAppSession() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: whatsappService.startSession,
    onSettled: () => queryClient.invalidateQueries({ queryKey: whatsappKeys.all }),
  })
}

/**
 * Desvinculación explícita; falla si el servicio no confirma el borrado local.
 * @returns Mutación de desvinculación.
 */
export function useLogoutWhatsAppSession() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async () => {
      const result = await whatsappService.logoutSession()
      if (!result?.success) {
        throw new Error(result?.error ?? 'No se pudieron eliminar las credenciales de WhatsApp de este equipo.')
      }
      return result
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: whatsappKeys.all }),
  })
}

/**
 * Refresca primero el estado y solo reabre el ciclo de QR si sigue desconectado.
 * @returns Función que refresca la conexión.
 */
export function useRefreshWhatsApp() {
  const queryClient = useQueryClient()

  return async () => {
    await queryClient.invalidateQueries({
      queryKey: whatsappKeys.status(),
      exact: true,
    })

    const currentStatus = queryClient.getQueryData<WhatsAppStatusResponse>(whatsappKeys.status())
    if (statusHasSession(currentStatus)) return

    const currentQR = queryClient.getQueryData<WhatsAppQRResponse>(whatsappKeys.qr())

    if (currentQR && isSessionEstablishedStatus(currentQR.status)) {
      queryClient.setQueryData<WhatsAppQRResponse>(whatsappKeys.qr(), {
        ...currentQR,
        status: currentStatus?.status ?? 'qr_pending',
        qr: undefined,
        dataUrl: undefined,
        message: 'La sesión no está lista. Consultando un nuevo código QR…',
      })
    }

    await queryClient.invalidateQueries({
      queryKey: whatsappKeys.qr(),
      exact: true,
    })
  }
}
