import { toLocalYMD } from '../../utils/dateFormat'

import type { DashboardFilterInput } from '../useDashboardSummary'

export type SalesPeriodPreset =
  | 'today'
  | 'yesterday'
  | 'last7'
  | 'last15'
  | 'thisWeek'
  | 'lastWeek'
  | 'thisQuarter'
  | 'last30'
  | 'thisMonth'
  | 'lastMonth'
  | 'thisYear'
  | 'lastYear'
  | 'custom'

export interface SalesPeriodOption {
  id: SalesPeriodPreset
  label: string
}

/** Periods offered by the sales chart, in display order. */
export const SALES_PERIOD_PRESETS: readonly SalesPeriodOption[] = [
  { id: 'today', label: 'Hoy' },
  { id: 'yesterday', label: 'Ayer' },
  { id: 'last7', label: 'Últimos 7 días' },
  { id: 'last15', label: 'Últimos 15 días' },
  { id: 'last30', label: 'Últimos 30 días' },
  { id: 'thisWeek', label: 'Esta semana' },
  { id: 'lastWeek', label: 'Semana anterior' },
  { id: 'thisMonth', label: 'Este mes' },
  { id: 'lastMonth', label: 'Mes anterior' },
  { id: 'thisQuarter', label: 'Este trimestre' },
  { id: 'thisYear', label: 'Este año' },
  { id: 'lastYear', label: 'Año anterior' },
  { id: 'custom', label: 'Rango personalizado' }
]

const DEFAULT_TIMEZONE = 'America/Bogota'
const YMD = /^(\d{4})-(\d{2})-(\d{2})$/

const pad = (value: number): string => String(value).padStart(2, '0')

/**
 * Calendar arithmetic on a plain date (UTC fields only: no timezone drift).
 * @param ymd - Calendar date (YYYY-MM-DD).
 * @param days - Days to add (negative to subtract).
 * @returns The shifted calendar date.
 */
const shift = (ymd: string, days: number): string => {
  const match = YMD.exec(ymd)
  if (!match) return ymd
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]) + days))
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`
}

const lastDayOfMonth = (year: number, month: number): number => new Date(Date.UTC(year, month, 0)).getUTCDate()

/**
 * Calendar range (inclusive, in the business timezone) of a period preset.
 *
 * @param preset - Period preset.
 * @param today - Today's calendar date (YYYY-MM-DD) in the business timezone.
 * @param customRange - Range for the `custom` preset.
 * @returns Inclusive `{ from, to }`, or null for an incomplete custom range.
 */
export const resolveSalesPeriodRange = (
  preset: SalesPeriodPreset,
  today: string,
  customRange?: { from?: string | null, to?: string | null } | null
): { from: string, to: string } | null => {
  const match = YMD.exec(today)
  if (!match) return null
  const year = Number(match[1])
  const month = Number(match[2])

  switch (preset) {
    case 'today':
      return { from: today, to: today }
    case 'yesterday':
      return { from: shift(today, -1), to: shift(today, -1) }
    case 'last7':
      return { from: shift(today, -6), to: today }
    case 'last15':
      return { from: shift(today, -14), to: today }
    case 'thisWeek':
    case 'lastWeek': {
      const weekday = new Date(today + 'T00:00:00Z').getUTCDay()
      const from = shift(today, -((weekday + 6) % 7) - (preset === 'lastWeek' ? 7 : 0))
      return { from, to: shift(from, 6) }
    }
    case 'thisQuarter': {
      const first = Math.floor((month - 1) / 3) * 3 + 1
      return { from: `${year}-${pad(first)}-01`, to: `${year}-${pad(first + 2)}-${lastDayOfMonth(year, first + 2)}` }
    }
    case 'last30':
      return { from: shift(today, -29), to: today }
    case 'thisMonth':
      return { from: `${year}-${pad(month)}-01`, to: `${year}-${pad(month)}-${pad(lastDayOfMonth(year, month))}` }
    case 'lastMonth': {
      const previousYear = month === 1 ? year - 1 : year
      const previousMonth = month === 1 ? 12 : month - 1
      return {
        from: `${previousYear}-${pad(previousMonth)}-01`,
        to: `${previousYear}-${pad(previousMonth)}-${pad(lastDayOfMonth(previousYear, previousMonth))}`
      }
    }
    case 'thisYear':
      return { from: `${year}-01-01`, to: `${year}-12-31` }
    case 'lastYear':
      return { from: `${year - 1}-01-01`, to: `${year - 1}-12-31` }
    case 'custom': {
      const from = customRange?.from ?? ''
      const to = customRange?.to ?? ''
      if (!YMD.test(from) || !YMD.test(to) || to < from) return null
      return { from, to }
    }
    default:
      return null
  }
}

/**
 * Builds the `DashboardFilterInput` of a period preset. Dates are calendar
 * dates of the business timezone; the server turns them into the UTC interval.
 *
 * @param preset - Period preset.
 * @param options - Timezone (fallback America/Bogota), reference instant and custom range.
 * @param options.timezone - Business IANA timezone.
 * @param options.now - Reference instant (defaults to now).
 * @param options.customRange - Inclusive range for the `custom` preset.
 * @returns The filter, or null for an incomplete custom range.
 */
export const buildSalesPeriodFilter = (
  preset: SalesPeriodPreset,
  options: {
    timezone?: string | null
    now?: Date
    customRange?: { from?: string | null, to?: string | null } | null
  } = {}
): DashboardFilterInput | null => {
  const timezone = options.timezone?.trim() || DEFAULT_TIMEZONE
  const today = toLocalYMD(options.now ?? new Date(), timezone)
  const range = resolveSalesPeriodRange(preset, today, options.customRange)
  if (!range) return null
  return { preset: 'custom', from: range.from, to: range.to, timezone }
}
