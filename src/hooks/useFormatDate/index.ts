import { formatHourAmPm, formatLongDate, toLocalYMD, type DateInput } from '../../utils/dateFormat'
import { useDateFormat } from '../useDateFormat'

interface UseFormatDateProps {
  date?: string | number | Date
  /** @deprecated the locale now comes from the store settings (DateFormatProvider). */
  local?: string
}

/**
 * Legacy API kept for compatibility: every value follows the store regional
 * settings. Prefer `useDateFormat()` in new code.
 * @param root0 - Formatting options.
 * @param root0.date - Date used for the values (default: now).
 * @returns Legacy date values plus the bound formatters.
 */
export const useFormatDate = ({ date }: UseFormatDateProps = {}) => {
  const formatter = useDateFormat()
  const { settings } = formatter
  const value = date ?? Date.now()
  const [year, month, day] = formatter.toLocalYMD(value).split('-')
  const fullDate = formatter.formatDate(value)

  return {
    ...formatter,
    day,
    month,
    year,
    fullDate,
    yearMonthDay: fullDate,
    numberDay: new Date(Date.UTC(Number(year), Number(month) - 1, Number(day))).getUTCDay(),
    shortDayName: formatter.formatDateIntl(value, { weekday: 'short' }),
    longDayName: formatter.formatDateIntl(value, { weekday: 'long' }),
    hourMinutes12: formatter.formatDateIntl(value, { hour: '2-digit', minute: '2-digit', hour12: true }),
    hourMinutes24: formatter.formatDateIntl(value, { hour: '2-digit', minute: '2-digit', hour12: false }),
    handleHourPmAM: formatHourAmPm,
    /**
     * "15 de mayo de 2025 a las 14:23" in the store timezone.
     * @param input - Date to format (Date, ISO, epoch or backend timestamp).
     * @returns Long date with time.
     */
    formatDateInTimeZone: (input: DateInput) => formatLongDate(input, settings, { time: true }),
    /**
     * YYYY-MM-DD in the store timezone (or the given one). Machine format.
     * @param input - Date to format (Date, ISO, epoch or backend timestamp).
     * @param timeZone - IANA timezone.
     * @returns YYYY-MM-DD.
     */
    formatToLocalDateYMD: (input: DateInput, timeZone: string = settings.timezone) => toLocalYMD(input, timeZone)
  }
}
