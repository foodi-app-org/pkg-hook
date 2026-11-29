import {
  createDateFormatter,
  formatDate,
  formatHourAmPm,
  resolveDateFormatSettings,
  toDate,
  toLocalYMD
} from './dateFormat'

// 2026-12-31 03:30 UTC => 2026-12-30 22:30 in Bogotá (UTC-5)
const ISO = '2026-12-31T03:30:00.000Z'

describe('dateFormat', () => {
  it('applies each configured pattern in the store timezone', () => {
    const base = resolveDateFormatSettings({ timezone: 'America/Bogota' })
    expect(formatDate(ISO, { ...base, dateFormat: 'DD/MM/YYYY' })).toBe('30/12/2026')
    expect(formatDate(ISO, { ...base, dateFormat: 'MM/DD/YYYY' })).toBe('12/30/2026')
    expect(formatDate(ISO, { ...base, dateFormat: 'YYYY-MM-DD' })).toBe('2026-12-30')
  })

  it('changes the calendar day with the timezone', () => {
    expect(createDateFormatter({ timezone: 'Europe/Madrid' }).formatDate(ISO)).toBe('31/12/2026')
  })

  it('accepts epoch strings, numbers and bare dates without shifting', () => {
    const ms = new Date(ISO).getTime()
    expect(toLocalYMD(String(ms))).toBe('2026-12-30')
    expect(toLocalYMD(ms)).toBe('2026-12-30')
    expect(toLocalYMD('2026-05-01')).toBe('2026-05-01')
    expect(toLocalYMD('2026-11-16 00:19:09.292 -0500')).toBe('2026-11-16')
    expect(toLocalYMD('2026-11-29 23:08:02.903 +00:00')).toBe('2026-11-29')
  })

  it('returns the fallback for empty or invalid input', () => {
    const f = createDateFormatter()
    expect(toDate('nope')).toBeNull()
    expect(f.formatDate(null)).toBe('')
    expect(f.formatDateTime('nope', { fallback: '—' })).toBe('—')
  })

  it('discards invalid settings', () => {
    expect(resolveDateFormatSettings({ dateFormat: 'X', timezone: 'Mars/Base' })).toMatchObject({
      dateFormat: 'DD/MM/YYYY',
      timezone: 'America/Bogota'
    })
  })

  it('formats 24h hours as AM/PM', () => {
    expect(formatHourAmPm('14:30')).toBe('2:30 PM')
    expect(formatHourAmPm('')).toBe('')
  })
})
