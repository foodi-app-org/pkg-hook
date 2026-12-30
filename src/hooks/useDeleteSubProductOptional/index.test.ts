const mockMutate = jest.fn()
jest.mock('@apollo/client', () => ({ ...jest.requireActual('@apollo/client'), useMutation: () => [mockMutate, { loading: false }] }))

import { useDeleteSubProductOptional } from './index'

describe('useDeleteSubProductOptional', () => {
  const run = async (): Promise<unknown> => {
    const setAlertBox = jest.fn()
    const [, remove] = useDeleteSubProductOptional({ setAlertBox })
    remove({ state: 1, opSubExPid: 'o1' })
    await new Promise(resolve => setTimeout(resolve, 0))
    return setAlertBox.mock.calls[0]?.[0]
  }

  it('avisa el éxito con el mensaje del servidor', async () => {
    mockMutate.mockResolvedValueOnce({ data: { DeleteExtFoodSubsOptional: { success: true, message: 'Eliminada' } } })
    expect(await run()).toEqual({ message: 'Eliminada', type: 'success' })
  })

  it.each([
    ['rechazo resuelto', () => mockMutate.mockResolvedValueOnce({ data: null, errors: [{ message: 'x' }] })],
    ['sin conexión', () => mockMutate.mockRejectedValueOnce(new Error('Failed to fetch'))]
  ])('%s: avisa el fallo', async (_name, prepare) => {
    prepare()
    expect(await run()).toMatchObject({ type: 'error', message: expect.stringContaining('No se pudo') })
  })
})
