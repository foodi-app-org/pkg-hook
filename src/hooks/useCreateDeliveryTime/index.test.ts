import { useCreateDeliveryTime } from './index'

const mockMutate = jest.fn()
jest.mock('@apollo/client', () => ({
    gql: (parts: TemplateStringsArray) => parts.join(''),
    useMutation: () => [mockMutate, { loading: false }]
}))

describe('useCreateDeliveryTime: notificaciones', () => {
    beforeEach(() => mockMutate.mockReset())

    it.each([[1, '1 minuto'], [30, '30 minutos']])('confirma el tiempo guardado (%s)', async (minutes, label) => {
        mockMutate.mockResolvedValue({ data: { createDeliveryTime: { success: true, message: 'Tiempo de entrega actualizado' } } })
        const sendNotification = jest.fn()
        await useCreateDeliveryTime({ sendNotification }).createDeliveryTime(minutes)

        expect(mockMutate).toHaveBeenCalledWith({ variables: { minutes } })
        expect(sendNotification).toHaveBeenCalledWith({
            title: 'Tiempo de entrega actualizado',
            description: `Tus clientes verán un tiempo estimado de ${label}.`,
            backgroundColor: 'success'
        })
    })

    it('conserva el mensaje de rechazo del servidor', async () => {
        mockMutate.mockResolvedValue({ data: { createDeliveryTime: { success: false, message: 'No se pudo actualizar el tiempo de entrega' } } })
        const sendNotification = jest.fn()
        await useCreateDeliveryTime({ sendNotification }).createDeliveryTime(30)
        expect(sendNotification).toHaveBeenCalledWith({
            title: 'No se pudo guardar',
            description: 'No se pudo actualizar el tiempo de entrega',
            backgroundColor: 'error'
        })
    })

    it('muestra el error de comunicación en español', async () => {
        mockMutate.mockRejectedValue(new Error('network'))
        const sendNotification = jest.fn()
        await useCreateDeliveryTime({ sendNotification }).createDeliveryTime(30)
        expect(sendNotification).toHaveBeenCalledWith(expect.objectContaining({
            title: 'No se pudo guardar',
            backgroundColor: 'error'
        }))
    })

    it('advierte el rango permitido sin realizar la consulta', async () => {
        const sendNotification = jest.fn()
        await useCreateDeliveryTime({ sendNotification }).createDeliveryTime(0)
        expect(mockMutate).not.toHaveBeenCalled()
        expect(sendNotification).toHaveBeenCalledWith(expect.objectContaining({ backgroundColor: 'warning' }))
    })
})
