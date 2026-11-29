/**
 * Single source of truth for displaying dates across the apps.
 *
 * Every formatter is pure and receives the store regional settings
 * (pattern, IANA timezone and locale), so the output always reflects what
 * the owner chose in "Configuración general > Regional".
 */

export type DateFormatPattern = 'DD/MM/YYYY' | 'MM/DD/YYYY' | 'YYYY-MM-DD'

export type DateInput = string | number | Date | null | undefined

export interface DateFormatSettings {
  /** Numeric date pattern chosen in settings. */
  dateFormat: DateFormatPattern
  /** IANA timezone, e.g. America/Bogota. */
  timezone: string
  /** BCP 47 locale used for month/day names and times. */
  locale: string
  /** Force 12h/24h clock. `undefined` = locale default. */
  hour12?: boolean
}

export const DATE_FORMAT_PATTERNS: DateFormatPattern[] = ['DD/MM/YYYY', 'MM/DD/YYYY', 'YYYY-MM-DD']

export const DEFAULT_DATE_FORMAT_SETTINGS: DateFormatSettings = {
  dateFormat: 'DD/MM/YYYY',
  timezone: 'America/Bogota',
  locale: 'es-CO'
}

const EMPTY = ''

/**
 * Normalizes any accepted input into a valid Date (or null).
 * Numeric strings are treated as epoch milliseconds (GraphQL often sends them).
 * A bare `YYYY-MM-DD` is read as that calendar day at noon UTC so no
 * timezone in the Americas/Europe shifts it to the previous/next day.
 * @param input - Date to format (Date, ISO, epoch or backend timestamp).
 * @returns A valid Date, or null.
 */
export const toDate = (input: DateInput): Date | null => {
  if (input === null || input === undefined || input === '') return null
  if (input instanceof Date) return Number.isNaN(input.getTime()) ? null : input
  if (typeof input === 'number') return toDate(new Date(input))
  const value = input.trim()
  if (/^-?\d+$/.test(value)) return toDate(new Date(Number(value)))
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return toDate(new Date(`${value}T12:00:00Z`))
  return toDate(new Date(normalizeSqlTimestamp(value)))
}

/**
 * Backend timestamps such as "2026-11-16 00:19:09.292 -0500" or
 * "2026-11-29 23:08:02.903 +00:00" are not ISO and Safari rejects them.
 * @param value - Raw timestamp text.
 * @returns An ISO-compatible string (unchanged when not matched).
 */
export const normalizeSqlTimestamp = (value: string): string => {
  const match = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?)\s*(Z|[+-]\d{2}:?\d{2})?$/.exec(value)
  if (!match) return value
  const [, day, time, zone] = match
  const offset = zone === undefined ? '' : zone === 'Z' ? 'Z' : zone.includes(':') ? zone : `${zone.slice(0, 3)}:${zone.slice(3)}`
  return `${day}T${time}${offset}`
}

const isPattern = (value: unknown): value is DateFormatPattern =>
  DATE_FORMAT_PATTERNS.includes(value as DateFormatPattern)

const isValidTimeZone = (timeZone: string): boolean => {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone })
    return true
  } catch {
    return false
  }
}

/**
 * Merges partial/unknown settings (e.g. raw values from the configuration API)
 * with the defaults, discarding invalid values.
 * @param partial - Raw or partial settings (e.g. configuration values).
 * @returns Complete, valid settings.
 */
export const resolveDateFormatSettings = (
  partial: Partial<Record<keyof DateFormatSettings, unknown>> = {}
): DateFormatSettings => ({
  dateFormat: isPattern(partial.dateFormat) ? partial.dateFormat : DEFAULT_DATE_FORMAT_SETTINGS.dateFormat,
  timezone: typeof partial.timezone === 'string' && isValidTimeZone(partial.timezone)
    ? partial.timezone
    : DEFAULT_DATE_FORMAT_SETTINGS.timezone,
  locale: typeof partial.locale === 'string' && partial.locale !== '' ? partial.locale : DEFAULT_DATE_FORMAT_SETTINGS.locale,
  hour12: typeof partial.hour12 === 'boolean' ? partial.hour12 : undefined
})

export interface ZonedDateParts {
  year: string
  month: string
  day: string
  hour: string
  minute: string
  second: string
}

/**
 * Calendar parts of `date` as seen in `timeZone`.
 * @param date - Date to split.
 * @param timeZone - IANA timezone.
 * @returns Zero-padded calendar parts.
 */
export const getZonedDateParts = (date: Date, timeZone: string): ZonedDateParts => {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23'
  }).formatToParts(date)
  const get = (type: Intl.DateTimeFormatPartTypes) => parts.find(p => p.type === type)?.value ?? ''
  return { year: get('year'), month: get('month'), day: get('day'), hour: get('hour'), minute: get('minute'), second: get('second') }
}

export interface FormatOptions {
  /** Returned when the input is empty/invalid. Default: '' */
  fallback?: string
}

/**
 * Numeric date following the configured pattern: 31/12/2026, 12/31/2026 or 2026-12-31.
 * @param input - Date to format (Date, ISO, epoch or backend timestamp).
 * @param settings - Store regional settings.
 * @param root0 - Formatting options.
 * @param root0.fallback - Text returned for empty or invalid input.
 * @returns Formatted date, or the fallback.
 */
export const formatDate = (input: DateInput, settings: DateFormatSettings, { fallback = EMPTY }: FormatOptions = {}): string => {
  const date = toDate(input)
  if (!date) return fallback
  const { year, month, day } = getZonedDateParts(date, settings.timezone)
  switch (settings.dateFormat) {
    case 'MM/DD/YYYY': return `${month}/${day}/${year}`
    case 'YYYY-MM-DD': return `${year}-${month}-${day}`
    default: return `${day}/${month}/${year}`
  }
}

/**
 * Hour and minute (optionally seconds) in the store timezone.
 * @param input - Date to format (Date, ISO, epoch or backend timestamp).
 * @param settings - Store regional settings.
 * @param root0 - Formatting options.
 * @param root0.fallback - Text returned for empty or invalid input.
 * @param root0.seconds - Include seconds.
 * @returns Formatted time, or the fallback.
 */
export const formatTime = (
  input: DateInput,
  settings: DateFormatSettings,
  { fallback = EMPTY, seconds = false }: FormatOptions & { seconds?: boolean } = {}
): string => {
  const date = toDate(input)
  if (!date) return fallback
  return new Intl.DateTimeFormat(settings.locale, {
    timeZone: settings.timezone,
    hour: '2-digit',
    minute: '2-digit',
    ...(seconds ? { second: '2-digit' } : {}),
    ...(settings.hour12 === undefined ? {} : { hour12: settings.hour12 })
  }).format(date)
}

/**
 * Configured date + time: "31/12/2026 02:30 p. m.".
 * @param input - Date to format (Date, ISO, epoch or backend timestamp).
 * @param settings - Store regional settings.
 * @param options - Intl options merged with the store locale/timezone.
 * @returns Formatted date and time, or the fallback.
 */
export const formatDateTime = (
  input: DateInput,
  settings: DateFormatSettings,
  options: FormatOptions & { seconds?: boolean } = {}
): string => {
  const date = toDate(input)
  if (!date) return options.fallback ?? EMPTY
  return `${formatDate(date, settings)} ${formatTime(date, settings, options)}`
}

/**
 * Human readable date with month name: "31 de diciembre de 2026" (+ time / weekday).
 * @param input - Date to format (Date, ISO, epoch or backend timestamp).
 * @param settings - Store regional settings.
 * @param root0 - Formatting options.
 * @param root0.fallback - Text returned for empty or invalid input.
 * @param root0.time - Append the time.
 * @param root0.weekday - Prefix the weekday.
 * @returns Human readable date, or the fallback.
 */
export const formatLongDate = (
  input: DateInput,
  settings: DateFormatSettings,
  { fallback = EMPTY, time = false, weekday = false }: FormatOptions & { time?: boolean, weekday?: boolean } = {}
): string => {
  const date = toDate(input)
  if (!date) return fallback
  const text = new Intl.DateTimeFormat(settings.locale, {
    timeZone: settings.timezone,
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    ...(weekday ? { weekday: 'long' } : {}),
    ...(time ? { hour: '2-digit', minute: '2-digit' } : {}),
    ...(time && settings.hour12 !== undefined ? { hour12: settings.hour12 } : {})
  }).format(date)
  return time ? text.replace(/,\s*(?=\d{1,2}:)/, ' a las ') : text
}

/**
 * Escape hatch for special labels (month names, weekdays, charts…):
 * any Intl options, always bound to the store locale and timezone.
 * @param input - Date to format (Date, ISO, epoch or backend timestamp).
 * @param settings - Store regional settings.
 * @param options - Intl options merged with the store locale/timezone.
 * @param root0 - Formatting options.
 * @param root0.fallback - Text returned for empty or invalid input.
 * @returns Formatted text, or the fallback.
 */
export const formatDateIntl = (
  input: DateInput,
  settings: DateFormatSettings,
  options: Intl.DateTimeFormatOptions,
  { fallback = EMPTY }: FormatOptions = {}
): string => {
  const date = toDate(input)
  if (!date) return fallback
  return new Intl.DateTimeFormat(settings.locale, { timeZone: settings.timezone, ...options }).format(date)
}

const RELATIVE_UNITS: Array<[Intl.RelativeTimeFormatUnit, number]> = [
  ['year', 31536000],
  ['month', 2592000],
  ['week', 604800],
  ['day', 86400],
  ['hour', 3600],
  ['minute', 60],
  ['second', 1]
]

/**
 * "hace 5 minutos", "en 2 días".
 * @param input - Date to format (Date, ISO, epoch or backend timestamp).
 * @param settings - Store regional settings.
 * @param root0 - Formatting options.
 * @param root0.fallback - Text returned for empty or invalid input.
 * @param root0.now - Reference epoch in ms.
 * @returns Relative time text, or the fallback.
 */
export const formatRelative = (
  input: DateInput,
  settings: DateFormatSettings,
  { fallback = EMPTY, now = Date.now() }: FormatOptions & { now?: number } = {}
): string => {
  const date = toDate(input)
  if (!date) return fallback
  const diff = Math.round((date.getTime() - now) / 1000)
  const rtf = new Intl.RelativeTimeFormat(settings.locale, { numeric: 'auto' })
  for (const [unit, secs] of RELATIVE_UNITS) {
    if (Math.abs(diff) >= secs || unit === 'second') return rtf.format(Math.round(diff / secs), unit)
  }
  return fallback
}

/**
 * Machine format YYYY-MM-DD of the calendar day in `timeZone`.
 * Use it for filters/API variables, never for display.
 * @param input - Date to format (Date, ISO, epoch or backend timestamp).
 * @param timeZone - IANA timezone.
 * @returns YYYY-MM-DD, or an empty string.
 */
export const toLocalYMD = (input: DateInput, timeZone: string = DEFAULT_DATE_FORMAT_SETTINGS.timezone): string => {
  const date = toDate(input)
  if (!date) return EMPTY
  const { year, month, day } = getZonedDateParts(date, timeZone)
  return `${year}-${month}-${day}`
}

/**
 * Converts "14:30" into "2:30 PM".
 * @param hour - 24h hour such as "14:30".
 * @returns Hour with AM/PM, or an empty string.
 */
export const formatHourAmPm = (hour?: string | null): string => {
  if (!hour) return EMPTY
  const [h, m = '0'] = hour.split(':')
  const date = new Date(Date.UTC(1999, 0, 1, Number(h), Number(m)))
  if (Number.isNaN(date.getTime())) return EMPTY
  return date.toLocaleString('en-US', { hour: 'numeric', minute: 'numeric', hour12: true, timeZone: 'UTC' })
}

export interface DateFormatter {
  settings: DateFormatSettings
  formatDate: (input: DateInput, options?: FormatOptions) => string
  formatTime: (input: DateInput, options?: FormatOptions & { seconds?: boolean }) => string
  formatDateTime: (input: DateInput, options?: FormatOptions & { seconds?: boolean }) => string
  formatLongDate: (input: DateInput, options?: FormatOptions & { time?: boolean, weekday?: boolean }) => string
  formatDateIntl: (input: DateInput, options: Intl.DateTimeFormatOptions, extra?: FormatOptions) => string
  formatRelative: (input: DateInput, options?: FormatOptions & { now?: number }) => string
  toLocalYMD: (input: DateInput) => string
}

/**
 * Binds every formatter to the given settings.
 * @param partial - Raw or partial settings (e.g. configuration values).
 * @returns Formatter bound to the settings.
 */
export const createDateFormatter = (partial?: Partial<DateFormatSettings>): DateFormatter => {
  const settings = resolveDateFormatSettings(partial)
  return {
    settings,
    formatDate: (input, options) => formatDate(input, settings, options),
    formatTime: (input, options) => formatTime(input, settings, options),
    formatDateTime: (input, options) => formatDateTime(input, settings, options),
    formatLongDate: (input, options) => formatLongDate(input, settings, options),
    formatDateIntl: (input, options, extra) => formatDateIntl(input, settings, options, extra),
    formatRelative: (input, options) => formatRelative(input, settings, options),
    toLocalYMD: (input) => toLocalYMD(input, settings.timezone)
  }
}
