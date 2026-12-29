import { toLocalYMD } from '../../utils/dateFormat'

import { buildSalesTrendModel } from './metrics'

import type { SalesMetricId, SalesTrend, SalesTrendInsights } from './types'

const roundedDivision = (sum: number, count: number): number => Math.sign(sum) * Math.round(Math.abs(sum) / count)

const addDays = (ymd: string, days: number): string => {
  const [year, month, day] = ymd.split('-').map(Number)
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10)
}

/**
 * Weeks and months cut by the period: four days of a week are not a bad week.
 *
 * @param trend - Payload with its range.
 * @param bucket - Bucket key.
 * @returns Whether the period covers only part of the bucket.
 */
const isCut = (trend: SalesTrend, bucket: string): boolean => {
  const { granularity, range } = trend
  if (!range || (granularity !== 'week' && granularity !== 'month')) return false
  const from = granularity === 'month' ? `${bucket.slice(0, 7)}-01` : bucket
  const until = granularity === 'month' ? `${addDays(from, 31).slice(0, 7)}-01` : addDays(from, 7)
  return from < toLocalYMD(range.startAt, range.timezone) || until > toLocalYMD(range.endAt, range.timezone)
}

/**
 * Findings of one additive indicator over the finished, complete intervals of a period.
 *
 * The interval in progress, the future ones and the weeks or months cut by the period are left out: comparing half a day with whole days
 * would always make it the worst one. The best and the worst are chosen among the intervals with
 * activity; the ones without it are counted apart and do weigh in the average and the median.
 *
 * @param trend - `getDashboardSalesTrend` payload.
 * @param metricId - Indicator to describe.
 * @returns The findings, or null for ratios (not additive) and with fewer than two finished intervals.
 */
export const buildSalesTrendInsights = (
  trend: SalesTrend | null | undefined,
  metricId: SalesMetricId
): SalesTrendInsights | null => {
  const metric = buildSalesTrendModel(trend, 'interval')?.metrics[metricId]
  if (!trend || !metric?.available || !metric.additive) return null

  // Integer minor units: the average of exact figures must not carry float noise.
  const scale = metric.unit === 'count' ? 1 : 100
  const closed = trend.points.flatMap((point, index) => {
    const value = metric.values[index]
    if (point.status !== 'closed' || value === null || isCut(trend, point.bucket)) return []
    const active = point.orders !== 0 || point.refundCount > 0 || (point.correctionCount ?? 0) > 0 || value !== 0
    return [{ index, minor: Math.round(value * scale), active }]
  })
  if (closed.length < 2) return null

  const active = closed.filter((item) => item.active)
  const best = active.reduce<typeof active[number] | null>((top, item) => (top === null || item.minor > top.minor ? item : top), null)
  const worst = active.reduce<typeof active[number] | null>((low, item) => (low === null || item.minor < low.minor ? item : low), null)
  const sorted = closed.map((item) => item.minor).sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  const median = sorted.length % 2 === 1 ? sorted[middle] : roundedDivision(sorted[middle - 1] + sorted[middle], 2)
  const total = closed.reduce((sum, item) => sum + item.minor, 0)

  return {
    intervals: closed.length,
    idleIntervals: closed.length - active.length,
    best: best && { index: best.index, value: best.minor / scale },
    // With a single active interval "the worst" would be the best one again.
    worst: worst && worst.index !== best?.index ? { index: worst.index, value: worst.minor / scale } : null,
    average: roundedDivision(total, closed.length) / scale,
    median: median / scale
  }
}
