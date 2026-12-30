import type { SalesTrend, SalesTrendPoint } from './types'

const MONEY = [
  'totalRevenue', 'totalGrossRevenue', 'totalRefunds', 'averageTicket', 'currentNetAverageTicket',
  'totalDiscounts', 'totalTaxes', 'totalTips', 'totalDelivery', 'totalCorrections', 'pendingRefunds'
] as const
const COUNTS = [
  'totalOrders', 'totalGrossOrders', 'totalRefundCount', 'totalCorrectedSales',
  'cancelledOrders', 'partiallyRefundedOrders', 'fullyRefundedOrders'
] as const
const POINT_MONEY = [
  'revenue', 'grossRevenue', 'refunds', 'discounts', 'taxes', 'tips', 'delivery', 'averageTicket', 'corrections'
] as const
const POINT_COUNTS = ['orders', 'refundCount', 'correctionCount'] as const

const minor = (value: unknown): boolean => {
  if (typeof value !== 'number' || !Number.isFinite(value)) return false
  const cents = value * 100
  return Number.isSafeInteger(Math.round(cents)) && Math.abs(cents - Math.round(cents)) <= 1e-6
}
const count = (value: unknown): boolean => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
const quantity = (value: unknown): boolean => typeof value === 'number' && Number.isFinite(value) && value >= 0
const nullable = (value: unknown): boolean => value === null || (typeof value === 'number' && Number.isFinite(value))
const validRange = (range: SalesTrend['range']): boolean =>
  range !== null && range !== undefined && typeof range.timezone === 'string' &&
  typeof range.startAt === 'string' && Number.isFinite(Date.parse(range.startAt)) &&
  typeof range.endAt === 'string' && Number.isFinite(Date.parse(range.endAt))

const validPoint = (point: SalesTrendPoint): boolean =>
  point !== null && point !== undefined && typeof point.bucket === 'string' && ['closed', 'open', 'future'].includes(point.status) &&
  POINT_MONEY.every((key) => point[key] === undefined ? key === 'corrections' : minor(point[key])) &&
  POINT_COUNTS.every((key) => point[key] === undefined ? key === 'correctionCount' : count(point[key])) &&
  quantity(point.unitsSold) &&
  (point.metrics === undefined || (Array.isArray(point.metrics) && point.metrics.every((item) =>
    item !== null && item !== undefined && typeof item.id === 'string' && nullable(item.value))))

/**
 * Reject malformed financial payloads before rendering.
 * @param trend - GraphQL trend payload.
 * @returns Whether the payload is safe to display.
 */
export const validSalesTrend = (trend: SalesTrend | null | undefined): trend is SalesTrend =>
  trend !== null && trend !== undefined && Array.isArray(trend.points) && Array.isArray(trend.previousPoints) &&
  ['hour', 'day', 'week', 'month'].includes(trend.granularity) &&
  validRange(trend.range) && validRange(trend.previousRange) &&
  typeof trend.isPartial === 'boolean' && typeof trend.asOf === 'string' &&
  MONEY.every((key) => trend[key] === undefined ? key === 'totalCorrections' : minor(trend[key])) &&
  COUNTS.every((key) => trend[key] === undefined ? key === 'totalCorrectedSales' : count(trend[key])) &&
  quantity(trend.totalUnitsSold) &&
  trend.points.every(validPoint) && trend.previousPoints.every(validPoint) &&
  (trend.metrics === undefined || (Array.isArray(trend.metrics) && trend.metrics.every((item) =>
    item !== null && item !== undefined && typeof item.id === 'string' && nullable(item.value) && nullable(item.previous) &&
    nullable(item.changeAbs) && nullable(item.changePct)))) &&
  (trend.coverage === null || trend.coverage === undefined || (
    nullable(trend.coverage.unitsPct) && nullable(trend.coverage.amountPct) &&
    count(trend.coverage.soldUnits) && count(trend.coverage.unknownCostUnits)
  ))
