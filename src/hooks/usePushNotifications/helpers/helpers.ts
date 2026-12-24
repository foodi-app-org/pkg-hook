import { runtimeBackendBase } from '../../../utils/posRuntime'

export type NotificationInfo = {
  title?: string
  /** Text displayed below the notification title. */
  description?: string
  body?: string
  icon?: string
  badge?: string
  image?: string
  tag?: string
  /** Relative path in your own application, e.g. '/orders'. */
  url?: string
}

export type PushSubscriptionResponse = {
  id: string
}

const DEFAULT_API_URL = 'http://localhost:4000'
/**
 * Push API base, read per request: the desktop runtime (OS-assigned backend
 * port) first; the build-time URL/default only on web/dev.
 * @returns {string} Base URL ('' on the desktop while the backend is unavailable).
 */
const apiUrl = (): string => runtimeBackendBase(process.env.NEXT_PUBLIC_PUSH_API_URL || DEFAULT_API_URL)
const VAPID_PUBLIC_KEY = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY || ''

/**
 * Push APIs require a secure context; localhost is considered secure by browsers.
 * @returns `true` si el navegador admite notificaciones push.
 */
export function isPushNotificationSupported(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false
  const secureContext = window.isSecureContext || ['localhost', '127.0.0.1', '::1'].includes(window.location.hostname)

  return Boolean(
    secureContext &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  )
}

/**
 * Decodifica la clave pública VAPID.
 * @param base64String Clave en base64 URL.
 * @returns Bytes de la clave.
 */
export function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4)
  const base64 = `${base64String}${padding}`.replace(/-/g, '+').replace(/_/g, '/')
  const rawData = window.atob(base64)
  const output = new Uint8Array(rawData.length)

  for (let index = 0; index < rawData.length; index += 1) {
    output[index] = rawData.charCodeAt(index)
  }

  return output
}

/**
 * Pide permiso para mostrar notificaciones.
 * @returns Permiso resultante.
 */
export async function askUserPermission(): Promise<NotificationPermission> {
  if (typeof Notification === 'undefined') {
    throw new Error('Este navegador no permite mostrar notificaciones.')
  }

  return Notification.requestPermission()
}

/**
 * Registra el service worker de notificaciones.
 * @returns Registro del service worker.
 */
export async function registerServiceWorker(): Promise<ServiceWorkerRegistration> {
  if (!isPushNotificationSupported()) {
    throw new Error('Las notificaciones push no están disponibles en este navegador o contexto.')
  }

  return navigator.serviceWorker.register('/sw.js', {
    scope: '/',
    updateViaCache: 'none'
  })
}

/**
 * Lee la suscripción push del navegador.
 * @returns Suscripción, o `null` si no hay.
 */
export async function getUserSubscription(): Promise<PushSubscription | null> {
  if (!isPushNotificationSupported()) return null

  const registration = await navigator.serviceWorker.ready
  return registration.pushManager.getSubscription()
}

/**
 * Crea la suscripción push del navegador.
 * @returns Suscripción creada.
 */
export async function createNotificationSubscription(): Promise<PushSubscription> {
  if (!isPushNotificationSupported()) {
    throw new Error('Las notificaciones push no están disponibles en este navegador.')
  }

  if (Notification.permission !== 'granted') {
    throw new Error('Primero debes permitir las notificaciones en el navegador.')
  }

  if (!VAPID_PUBLIC_KEY) {
    throw new Error('Falta configurar NEXT_PUBLIC_VAPID_PUBLIC_KEY en las variables de entorno.')
  }

  const registration = await navigator.serviceWorker.ready
  const existingSubscription = await registration.pushManager.getSubscription()

  if (existingSubscription) return existingSubscription

  try {
    return await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY)
    })
  } catch (cause) {
    throw await toSubscribeError(cause)
  }
}

type BraveNavigator = Navigator & { brave?: { isBrave?: () => Promise<boolean> } }

/**
 * Brave ships with Google's push service (FCM) disabled; Chromium then aborts every subscribe.
 * @returns `true` si el navegador es Brave.
 */
export async function isBraveBrowser(): Promise<boolean> {
  try {
    const brave = (navigator as BraveNavigator).brave
    return Boolean(brave && (await brave.isBrave?.()) !== false)
  } catch {
    return false
  }
}

/**
 * Turns the browser's opaque subscribe failures into actionable messages.
 * - AbortError "push service error": the browser could not reach its push
 *   service (Brave default, FCM blocked by network/VPN/adblock).
 * - InvalidAccessError: malformed NEXT_PUBLIC_VAPID_PUBLIC_KEY.
 * - InvalidStateError: a previous subscription was made with another key.
 * @param cause Error original de la suscripción.
 * @returns Error con un mensaje accionable.
 */
async function toSubscribeError(cause: unknown): Promise<Error> {
  const name = cause instanceof Error || cause instanceof DOMException ? cause.name : ''

  if (name === 'AbortError') {
    if (await isBraveBrowser()) {
      return new Error(
        'Brave bloquea las notificaciones push por defecto. Abre brave://settings/privacy, activa "Usar los servicios de Google para mensajería push", reinicia el navegador y vuelve a intentarlo.'
      )
    }
    return new Error(
      'El navegador no pudo conectarse a su servicio de notificaciones. Revisa tu conexión, VPN o bloqueador de anuncios y vuelve a intentarlo.'
    )
  }

  if (name === 'InvalidAccessError') {
    return new Error('La clave pública VAPID configurada no es válida (NEXT_PUBLIC_VAPID_PUBLIC_KEY).')
  }

  if (name === 'InvalidStateError') {
    return new Error('Este dispositivo tiene una suscripción anterior con otra clave. Borra los datos del sitio y vuelve a activarlas.')
  }

  return cause instanceof Error ? cause : new Error(String(cause))
}

/**
 * Petición JSON al servidor local.
 * @param path Ruta del servidor.
 * @param init Opciones de `fetch`.
 * @returns Respuesta del servidor.
 */
async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const base = apiUrl()
  if (!base) throw new Error('El servidor local no está disponible.')
  const response = await fetch(`${base}${path}`, {
    ...init,
    headers: {
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      ...init.headers
    }
  })

  if (!response.ok) {
    const detail = await response.text().catch(() => '')
    throw new Error(`${init.method || 'GET'} ${path}: ${response.status}${detail ? ` — ${detail}` : ''}`)
  }

  if (response.status === 204) return undefined as T
  return await response.json() as T
}

/**
 * Petición POST al servidor local.
 * @param path Ruta del servidor.
 * @param body Cuerpo que se envía como JSON.
 * @returns Respuesta del servidor.
 */
export function post<T = unknown>(path: string, body: unknown): Promise<T> {
  return request<T>(path, { method: 'POST', body: JSON.stringify(body) })
}

/**
 * Petición GET al servidor local.
 * @param path Ruta del servidor.
 * @returns Respuesta del servidor.
 */
export function get<T = unknown>(path: string): Promise<T> {
  return request<T>(path, { method: 'GET' })
}

/**
 * Saves/upserts a subscription in the application backend.
 * @param subscription Suscripción del navegador.
 * @returns Respuesta del servidor.
 */
export async function saveSubscriptionOnPushServer(subscription: PushSubscription): Promise<PushSubscriptionResponse> {
  const response = await post<PushSubscriptionResponse>('/subscription2', subscription.toJSON())

  if (!response || typeof response.id !== 'string' || response.id.length === 0) {
    throw new Error('El servidor de notificaciones no devolvió un id de suscripción válido.')
  }

  return response
}

/**
 * Asks the backend to send a push. The private VAPID key must stay on the backend.
 * @param subscriptionId Suscripción de destino.
 * @param notification Contenido de la notificación.
 */
export async function sendPushNotification(
  subscriptionId: string,
  notification?: NotificationInfo
): Promise<void> {
  const id = encodeURIComponent(subscriptionId)

  if (notification) {
    await post(`/subscription/${id}/notify`, {
      title: notification.title || 'Notificación',
      body: notification.body || notification.description || '',
      icon: notification.icon || '/icons/icon-192x192.png',
      badge: notification.badge || '/icons/badge-72x72.png',
      image: notification.image,
      tag: notification.tag || 'app-notification',
      url: notification.url || '/'
    })
    return
  }

  // Legacy endpoint retained for compatibility with the original API.
  await get(`/subscription/${id}`)
}

/**
 * Shows a local notification from the current page; this does not send a remote push.
 * @param info Contenido de la notificación.
 */
export async function showLocalNotification(info: NotificationInfo): Promise<void> {
  if (!isPushNotificationSupported()) {
    throw new Error('Este navegador no permite mostrar notificaciones.')
  }
  if (Notification.permission !== 'granted') {
    throw new Error('Debes permitir las notificaciones antes de mostrar una.')
  }

  const registration = await navigator.serviceWorker.ready
  const options: NotificationOptions & { image?: string } = {
    body: info.body || info.description || '',
    icon: info.icon || '/icons/icon-192x192.png',
    badge: info.badge || '/icons/badge-72x72.png',
    tag: info.tag || 'local-notification',
    data: { url: info.url || '/' }
  }
  if (info.image) options.image = info.image

  await registration.showNotification(info.title || 'Notificación', options)
}
