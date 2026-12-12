import { classifyRefundError, getRefundFailure, refundErrorCode, refundStockLines, runRefundOperation } from './errors'

import type { RefundErrorKind, RefundErrorRecovery } from './errors'

const TABLE: [string, RefundErrorKind, RefundErrorRecovery][] = [
  ['FORBIDDEN', 'AUTHORIZATION', 'NONE'],
  ['REFUND_FORBIDDEN', 'AUTHORIZATION', 'NONE'],
  ['REFUND_CASH_OPERATOR', 'AUTHORIZATION', 'CHANGE_CASH'],
  ['REFUND_SECOND_APPROVER_REQUIRED', 'AUTHORIZATION', 'NONE'],
  ['REFUND_INVALID_INPUT', 'RECOVERABLE', 'FIX_INPUT'],
  ['REFUND_SCOPE', 'RECOVERABLE', 'FIX_INPUT'],
  ['REFUND_LINES', 'RECOVERABLE', 'FIX_INPUT'],
  ['REFUND_DUPLICATE_LINE', 'RECOVERABLE', 'FIX_INPUT'],
  ['REFUND_INVALID_DISPOSITION', 'RECOVERABLE', 'FIX_INPUT'],
  ['REFUND_INVALID_QUANTITY', 'RECOVERABLE', 'FIX_INPUT'],
  ['REFUND_NOT_VERIFIED', 'RECOVERABLE', 'FIX_INPUT'],
  ['REFUND_LINE_NOT_FOUND', 'STATE_STALE', 'REFRESH'],
  ['REFUND_NOTHING_LEFT', 'STATE_STALE', 'REFRESH'],
  ['REFUND_QUANTITY_EXCEEDED', 'STATE_STALE', 'REFRESH'],
  ['REFUND_PENDING_EXISTS', 'STATE_STALE', 'REFRESH'],
  ['REFUND_NOT_FOUND', 'STATE_STALE', 'REFRESH'],
  ['REFUND_INVALID_STATE', 'STATE_STALE', 'REFRESH'],
  ['SESSION_NOT_OPEN', 'STATE_STALE', 'CHANGE_CASH'],
  ['REFUND_CASH_CHANGED', 'RECOVERABLE', 'REFRESH'],
  ['REFUND_CASH_SESSION_REQUIRED', 'RECOVERABLE', 'CHANGE_CASH'],
  ['SESSION_NOT_FOUND', 'RECOVERABLE', 'CHANGE_CASH'],
  ['REFUND_CASH_INSUFFICIENT', 'RECOVERABLE', 'CHANGE_CASH'],
  ['REFUND_CASH_NOT_REPRESENTABLE', 'RECOVERABLE', 'CHANGE_CASH'],
  ['REFUND_STOCK_MISSING', 'RECOVERABLE', 'FIX_INPUT'],
  ['REFUND_STOCK_UNMANAGED', 'RECOVERABLE', 'FIX_INPUT'],
  ['REFUND_WRONG_METHOD', 'DEFINITIVE', 'NONE'],
  ['REFUND_IDEMPOTENCY_CONFLICT', 'RECOVERABLE', 'NEW_KEY'],
  ['REFUND_RETRYABLE', 'RETRYABLE', 'RETRY_SAME_KEY'],
  ['REFUND_EXTERNAL_REFERENCE_DUPLICATE', 'DEFINITIVE', 'FIX_INPUT'],
  ['REFUND_MANAGED_BY_CANCELLATION', 'DEFINITIVE', 'NONE'],
  ...([
    'REFUND_SALE_NOT_FOUND', 'REFUND_LEGACY_SALE', 'REFUND_PAYMENT_UNSUPPORTED', 'REFUND_SOLD_QUANTITY_MISMATCH',
    'REFUND_SALE_INVALID', 'REFUND_FINANCIAL_MISMATCH', 'REFUND_PAYMENT_MISMATCH', 'REFUND_REPORT_LIMIT',
    'REFUND_AMOUNT', 'REFUND_TAX_SPLIT', 'REFUND_INVALID_TOTAL', 'REFUND_ALLOCATION', 'REFUND_INVALID_EXTRAS',
    'REFUND_EXTRA_MISSING', 'REFUND_STOCK_RANGE', 'REFUND_TENANT_MISMATCH'
  ].map((code): [string, RefundErrorKind, RefundErrorRecovery] => [code, 'DEFINITIVE', 'NONE']))
]

describe('classifyRefundError', () => {
  it.each(TABLE)('%s => %s / %s', (code, kind, recovery) => {
    expect(classifyRefundError(code)).toEqual({ code, kind, recovery, verifyByKey: kind === 'RETRYABLE' })
  })

  it.each([undefined, null, '', 'REFUND_SOMETHING_NEW', 'NETWORK', 'refund_retryable'])('%p is uncertain: verify by key, retry same key', code => {
    const result = classifyRefundError(code)
    expect(result).toMatchObject({ kind: 'UNCERTAIN', recovery: 'RETRY_SAME_KEY', verifyByKey: true })
    expect(result.code).toBe(typeof code === 'string' && code !== '' ? code : null)
  })
})

describe('refundErrorCode', () => {
  it('reads extensions.code of the first GraphQL error only', () => {
    expect(refundErrorCode({ graphQLErrors: [{ extensions: { code: 'REFUND_SCOPE' } }, { extensions: { code: 'X' } }] })).toBe('REFUND_SCOPE')
    expect(refundErrorCode({ graphQLErrors: [{ extensions: { code: 7 } }] })).toBeUndefined()
    expect(refundErrorCode({ graphQLErrors: [] })).toBeUndefined()
    expect(refundErrorCode(new Error('offline'))).toBeUndefined()
    expect(refundErrorCode(null)).toBeUndefined()
  })
})

describe('refundStockLines', () => {
  const withLines = (lines: unknown) => ({ graphQLErrors: [{ extensions: { code: 'REFUND_STOCK_MISSING', details: { lines } } }] })
  const valid = { shoppingCartId: 'c1', productName: 'Pan', catalogProductId: 'p1', reason: 'MISSING' }

  it('reads every failing line, with optional catalogExtraId', () => {
    expect(refundStockLines(withLines([valid, { ...valid, shoppingCartId: 'c2', catalogExtraId: 'e9', reason: 'OTHER_STORE' }, { ...valid, shoppingCartId: 'c3', reason: 'UNMANAGED', catalogExtraId: null }]))).toEqual([
      valid,
      { ...valid, shoppingCartId: 'c2', catalogExtraId: 'e9', reason: 'OTHER_STORE' },
      { ...valid, shoppingCartId: 'c3', reason: 'UNMANAGED' }
    ])
  })

  it('drops malformed entries and returns [] when there is nothing valid', () => {
    expect(refundStockLines(withLines([valid, { ...valid, reason: 'OTHER' }, { ...valid, shoppingCartId: '' }, { ...valid, catalogProductId: 3 }, { ...valid, productName: null }, { ...valid, catalogExtraId: 5 }, null, 'x']))).toEqual([valid])
    expect(refundStockLines(withLines('nope'))).toEqual([])
    expect(refundStockLines({ graphQLErrors: [{ extensions: { code: 'REFUND_STOCK_MISSING' } }] })).toEqual([])
    expect(refundStockLines({ graphQLErrors: [null] })).toEqual([])
    expect(refundStockLines(new Error('offline'))).toEqual([])
    expect(refundStockLines(undefined)).toEqual([])
  })

  it('stock errors stay RECOVERABLE / FIX_INPUT', () => {
    expect(classifyRefundError('REFUND_STOCK_MISSING')).toMatchObject({ kind: 'RECOVERABLE', recovery: 'FIX_INPUT', verifyByKey: false })
  })
})

describe('runRefundOperation', () => {
  const gqlError = (code: string): Error => Object.assign(new Error(code), { graphQLErrors: [{ extensions: { code } }] })

  it('returns the result and does not refresh on success', async () => {
    const recover = jest.fn(async () => undefined)
    await expect(runRefundOperation('request', 'k1', async () => 'ok', recover)).resolves.toBe('ok')
    expect(recover).not.toHaveBeenCalled()
  })

  it.each(['REFUND_RETRYABLE', 'NOT_A_KNOWN_CODE'])('%s: refreshes, keeps the original error and marks verification with the same key', async code => {
    const original = gqlError(code)
    const recover = jest.fn(async () => undefined)
    const thrown = await runRefundOperation('confirmExternal', 'key-7', async () => { throw original }, recover).catch((error: unknown) => error)
    expect(thrown).toBe(original)
    expect(recover).toHaveBeenCalledTimes(1)
    expect(getRefundFailure(thrown)).toMatchObject({ operation: 'confirmExternal', idempotencyKey: 'key-7', code, verifyByKey: true, recovery: 'RETRY_SAME_KEY' })
  })

  it('network error without code is uncertain; a failing refresh does not replace the error', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined)
    const original = new Error('timeout')
    const thrown = await runRefundOperation('cancel', 'k2', async () => { throw original }, async () => { throw new Error('offline') }).catch((error: unknown) => error)
    expect(thrown).toBe(original)
    expect(getRefundFailure(thrown)).toMatchObject({ kind: 'UNCERTAIN', code: null, verifyByKey: true })
    expect(warn).toHaveBeenCalled()
    warn.mockRestore()
  })

  it('definitive codes do not refresh and are still marked', async () => {
    const recover = jest.fn(async () => undefined)
    const thrown = await runRefundOperation('request', 'k3', async () => { throw gqlError('REFUND_QUANTITY_EXCEEDED') }, recover).catch((error: unknown) => error)
    expect(recover).not.toHaveBeenCalled()
    expect(getRefundFailure(thrown)).toMatchObject({ kind: 'STATE_STALE', recovery: 'REFRESH', verifyByKey: false, idempotencyKey: 'k3' })
  })

  it('non-Error throws become an Error with the marker', async () => {
    const thrown = await runRefundOperation('request', 'k4', async () => { throw 'boom' as unknown as Error }, async () => undefined).catch((error: unknown) => error)
    expect(thrown).toBeInstanceOf(Error)
    expect(getRefundFailure(thrown)?.kind).toBe('UNCERTAIN')
    expect(getRefundFailure(new Error('plain'))).toBeNull()
  })
})
