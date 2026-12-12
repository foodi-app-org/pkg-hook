import { readOrderOperatorSchema } from './operator-schema'

const unknownField = (field: string) => ({
  message: `Cannot query field "${field}"`,
  extensions: { code: 'GRAPHQL_VALIDATION_FAILED' }
})

it('retains profile data against an old schema returning HTTP 400', async () => {
  const data = { actorEmployeeId: 'employee-1' }
  const query = jest.fn()
    .mockRejectedValueOnce({ networkError: { result: { errors: [unknownField('saleAttendant'), unknownField('actorEmployeeName')] } } })
    .mockResolvedValueOnce({ data })

  await expect(readOrderOperatorSchema(query)).resolves.toEqual(data)
  expect(query.mock.calls).toEqual([['administrative'], ['legacy']])
})

it('retains employee names when GraphQL returns validation errors with HTTP 200', async () => {
  const data = { actorEmployeeName: 'Ana' }
  const query = jest.fn()
    .mockResolvedValueOnce({ errors: [unknownField('saleAttendant')] })
    .mockResolvedValueOnce({ data })

  await expect(readOrderOperatorSchema(query)).resolves.toEqual(data)
  expect(query.mock.calls).toEqual([['administrative'], ['named']])
})

it('does not retry unrelated errors as a legacy read', async () => {
  const forbidden = new Error('FORBIDDEN')
  const query = jest.fn().mockRejectedValueOnce(forbidden)

  await expect(readOrderOperatorSchema(query)).rejects.toBe(forbidden)
  expect(query).toHaveBeenCalledTimes(1)
})

it('falls back to legacy when HTTP 200 reports both fields missing', async () => {
  const data = { actorEmployeeId: 'employee-1' }
  const query = jest.fn()
    .mockResolvedValueOnce({ errors: [unknownField('saleAttendant'), unknownField('actorEmployeeName')] })
    .mockResolvedValueOnce({ data })

  await expect(readOrderOperatorSchema(query)).resolves.toEqual(data)
  expect(query.mock.calls).toEqual([['administrative'], ['legacy']])
})

it('falls back to legacy when only actorEmployeeName is missing', async () => {
  const data = { actorEmployeeId: 'employee-1' }
  const query = jest.fn()
    .mockResolvedValueOnce({ errors: [unknownField('actorEmployeeName')] })
    .mockResolvedValueOnce({ data })

  await expect(readOrderOperatorSchema(query)).resolves.toEqual(data)
  expect(query.mock.calls).toEqual([['administrative'], ['legacy']])
})

it('throws a non-validation error returned with HTTP 200 and no data', async () => {
  const query = jest.fn().mockResolvedValueOnce({ errors: [{ message: 'UNAUTHENTICATED', extensions: { code: 'UNAUTHENTICATED' } }] })

  await expect(readOrderOperatorSchema(query)).rejects.toThrow('UNAUTHENTICATED')
  expect(query).toHaveBeenCalledTimes(1)
})

it('keeps partial data when permission errors accompany it', async () => {
  const data = { getOneSalesStore: { success: true } }
  const query = jest.fn().mockResolvedValueOnce({ data, errors: [{ message: 'FORBIDDEN' }] })

  await expect(readOrderOperatorSchema(query)).resolves.toEqual(data)
})

it('throws when the legacy read also fails without data', async () => {
  const query = jest.fn()
    .mockResolvedValueOnce({ errors: [unknownField('saleAttendant'), unknownField('actorEmployeeName')] })
    .mockResolvedValueOnce({ errors: [{ message: 'INTERNAL_SERVER_ERROR' }] })

  await expect(readOrderOperatorSchema(query)).rejects.toThrow('INTERNAL_SERVER_ERROR')
})
