/**
 * Refund error classification. Codes are matched one by one: a `REFUND_` prefix says
 * nothing about whether the attempt committed, so it is never used as a rule.
 */
export type RefundErrorKind = 'DEFINITIVE' | 'RECOVERABLE' | 'AUTHORIZATION' | 'STATE_STALE' | 'RETRYABLE' | 'UNCERTAIN'
export type RefundErrorRecovery = 'CHANGE_CASH' | 'REFRESH' | 'FIX_INPUT' | 'RETRY_SAME_KEY' | 'NEW_KEY' | 'NONE'
export type RefundOperation = 'request' | 'confirmExternal' | 'cancel'

export interface RefundErrorClassification {
  /** Code as received; null when there was none (network failure, timeout, unreadable response). */
  code: string | null
  kind: RefundErrorKind
  recovery: RefundErrorRecovery
  /**
   * The outcome is unknown: before any retry, look the operation up by its idempotency key
   * (`findRefundByKey`) and, if it is not there, retry with the SAME key. Never a new key.
   */
  verifyByKey: boolean
}

type Rule = Pick<RefundErrorClassification, 'kind' | 'recovery'>

const rules = (kind: RefundErrorKind, recovery: RefundErrorRecovery, codes: readonly string[]): [string, Rule][] =>
  codes.map(code => [code, { kind, recovery }])

const RULES: ReadonlyMap<string, Rule> = new Map<string, Rule>([
  ...rules('AUTHORIZATION', 'NONE', ['FORBIDDEN', 'REFUND_FORBIDDEN', 'REFUND_SECOND_APPROVER_REQUIRED']),
  ...rules('AUTHORIZATION', 'CHANGE_CASH', ['REFUND_CASH_OPERATOR']),
  ...rules('RECOVERABLE', 'FIX_INPUT', [
    'REFUND_INVALID_INPUT', 'REFUND_SCOPE', 'REFUND_LINES', 'REFUND_DUPLICATE_LINE',
    'REFUND_INVALID_DISPOSITION', 'REFUND_INVALID_QUANTITY', 'REFUND_NOT_VERIFIED',
    // Change the disposition and resend with the same key.
    'REFUND_STOCK_MISSING', 'REFUND_STOCK_UNMANAGED'
  ]),
  ...rules('STATE_STALE', 'REFRESH', [
    'REFUND_LINE_NOT_FOUND', 'REFUND_NOTHING_LEFT', 'REFUND_QUANTITY_EXCEEDED',
    'REFUND_PENDING_EXISTS', 'REFUND_NOT_FOUND', 'REFUND_INVALID_STATE'
  ]),
  ...rules('STATE_STALE', 'CHANGE_CASH', ['SESSION_NOT_OPEN']),
  // Quote the cash again and resend with the same key.
  ...rules('RECOVERABLE', 'REFRESH', ['REFUND_CASH_CHANGED']),
  ...rules('RECOVERABLE', 'CHANGE_CASH', [
    'REFUND_CASH_SESSION_REQUIRED', 'SESSION_NOT_FOUND', 'REFUND_CASH_INSUFFICIENT', 'REFUND_CASH_NOT_REPRESENTABLE'
  ]),
  // The key is bound to another payload: a request needs a new key.
  ...rules('RECOVERABLE', 'NEW_KEY', ['REFUND_IDEMPOTENCY_CONFLICT']),
  ...rules('RETRYABLE', 'RETRY_SAME_KEY', ['REFUND_RETRYABLE']),
  // The external voucher already belongs to another refund: retrying repeats it; fix the reference.
  ...rules('DEFINITIVE', 'FIX_INPUT', ['REFUND_EXTERNAL_REFERENCE_DUPLICATE']),
  ...rules('DEFINITIVE', 'NONE', [
    // Devolución de una cancelación: se confirma o retira desde Cancelaciones (nada se registró aquí).
    'REFUND_MANAGED_BY_CANCELLATION',
    'REFUND_WRONG_METHOD', 'REFUND_SALE_NOT_FOUND', 'REFUND_LEGACY_SALE', 'REFUND_PAYMENT_UNSUPPORTED',
    'REFUND_SOLD_QUANTITY_MISMATCH', 'REFUND_SALE_INVALID', 'REFUND_FINANCIAL_MISMATCH', 'REFUND_PAYMENT_MISMATCH',
    'REFUND_REPORT_LIMIT', 'REFUND_AMOUNT', 'REFUND_TAX_SPLIT', 'REFUND_INVALID_TOTAL', 'REFUND_ALLOCATION',
    'REFUND_INVALID_EXTRAS', 'REFUND_EXTRA_MISSING', 'REFUND_STOCK_RANGE', 'REFUND_TENANT_MISMATCH'
  ])
])

/**
 * Classifies a refund error code. A missing or unknown code means the outcome is unknown.
 * @param code - `extensions.code` of the GraphQL error, if any.
 * @returns Kind, recovery action and whether the attempt must be verified by its key first.
 */
export function classifyRefundError (code?: string | null): RefundErrorClassification {
  const rule = typeof code === 'string' ? RULES.get(code) : undefined
  const kind = rule?.kind ?? 'UNCERTAIN'

  return {
    code: typeof code === 'string' && code !== '' ? code : null,
    kind,
    recovery: rule?.recovery ?? 'RETRY_SAME_KEY',
    verifyByKey: kind === 'UNCERTAIN' || kind === 'RETRYABLE'
  }
}

/**
 * Application code of an Apollo/GraphQL error.
 * @param error - Anything thrown by a refund operation.
 * @returns `extensions.code` of the first GraphQL error, or undefined.
 */
export function refundErrorCode (error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null || !('graphQLErrors' in error)) return undefined
  const errors = (error as { graphQLErrors?: unknown }).graphQLErrors
  if (!Array.isArray(errors)) return undefined
  const first: unknown = errors[0]
  if (typeof first !== 'object' || first === null) return undefined
  const code = (first as { extensions?: { code?: unknown } }).extensions?.code

  return typeof code === 'string' ? code : undefined
}

/** A line rejected by REFUND_STOCK_MISSING / REFUND_STOCK_UNMANAGED. */
export interface RefundStockLine {
  shoppingCartId: string
  productName: string
  catalogProductId: string
  catalogExtraId?: string
  reason: 'OTHER_STORE' | 'MISSING' | 'UNMANAGED'
}

const STOCK_REASONS = new Set<string>(['OTHER_STORE', 'MISSING', 'UNMANAGED'])

/**
 * Validates one entry of `extensions.details.lines`.
 * @param value - Raw entry.
 * @returns The typed line, or null when its shape is invalid.
 */
function stockLine (value: unknown): RefundStockLine | null {
  if (typeof value !== 'object' || value === null) return null
  const raw = value as Record<string, unknown>
  const { shoppingCartId, productName, catalogProductId, catalogExtraId, reason } = raw
  if (typeof shoppingCartId !== 'string' || shoppingCartId === '' || typeof productName !== 'string' ||
    typeof catalogProductId !== 'string' || typeof reason !== 'string' || !STOCK_REASONS.has(reason)) return null
  if (catalogExtraId !== undefined && catalogExtraId !== null && typeof catalogExtraId !== 'string') return null
  const line: RefundStockLine = { shoppingCartId, productName, catalogProductId, reason: reason as RefundStockLine['reason'] }

  return typeof catalogExtraId === 'string' ? { ...line, catalogExtraId } : line
}

/**
 * Lines that cannot be restocked, from a REFUND_STOCK_* error (all failing lines in one error).
 * @param error - Error thrown by a refund operation.
 * @returns Valid lines of `graphQLErrors[0].extensions.details.lines`; [] when absent or malformed.
 */
export function refundStockLines (error: unknown): RefundStockLine[] {
  if (typeof error !== 'object' || error === null || !('graphQLErrors' in error)) return []
  const errors = (error as { graphQLErrors?: unknown }).graphQLErrors
  if (!Array.isArray(errors)) return []
  const first: unknown = errors[0]
  if (typeof first !== 'object' || first === null) return []
  const lines = (first as { extensions?: { details?: { lines?: unknown } | null } | null }).extensions?.details?.lines
  if (!Array.isArray(lines)) return []

  return lines.map(stockLine).filter((line): line is RefundStockLine => line !== null)
}

/** Attached to every error thrown by `request`, `confirmExternal` and `cancel`. */
export interface RefundFailure extends RefundErrorClassification {
  operation: RefundOperation
  /** Key of the failed attempt. When `verifyByKey` is true, a retry must reuse it. */
  idempotencyKey: string
}

export type RefundOperationError = Error & { refundFailure: RefundFailure }

/**
 * Reads the failure marker of a refund operation error.
 * @param error - Error thrown by `request`, `confirmExternal` or `cancel`.
 * @returns The marker, or null when the error did not come from a refund operation.
 */
export function getRefundFailure (error: unknown): RefundFailure | null {
  if (typeof error !== 'object' || error === null || !('refundFailure' in error)) return null
  const failure = (error as { refundFailure?: unknown }).refundFailure

  return typeof failure === 'object' && failure !== null ? failure as RefundFailure : null
}

/**
 * Runs a refund mutation. On failure nothing is regenerated: when the outcome is unknown
 * (no code, unknown code, REFUND_RETRYABLE) the views are refreshed so the caller can verify
 * by key, and the original error is rethrown with a `refundFailure` marker (its GraphQL
 * details are kept).
 * @param operation - Operation name, for the marker.
 * @param idempotencyKey - Key sent with the attempt.
 * @param execute - The mutation; must throw when its result is not verifiable.
 * @param recover - Refresh used when the outcome is unknown; its failure is only logged.
 * @returns The mutation result.
 */
export async function runRefundOperation<T> (
  operation: RefundOperation,
  idempotencyKey: string,
  execute: () => Promise<T>,
  recover: () => Promise<void>
): Promise<T> {
  try {
    return await execute()
  } catch (error) {
    const failure: RefundFailure = { ...classifyRefundError(refundErrorCode(error)), operation, idempotencyKey }
    if (failure.verifyByKey) {
      await recover().catch((refreshError: unknown) => console.warn('[refunds] refresh failed after an uncertain outcome', refreshError))
    }
    const target = error instanceof Error ? error : new Error('Resultado de devolución no verificable')
    throw Object.assign(target, { refundFailure: failure }) as RefundOperationError
  }
}
