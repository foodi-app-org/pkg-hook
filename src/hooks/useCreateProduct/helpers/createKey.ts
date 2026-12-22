import { UtilsRandomBytes } from '../../../utils/isomorphicRandom'

/**
 * Identificador (UUID v4) de un alta de producto. El servidor lo usa como id del producto: repetir el alta
 * con el mismo devuelve el ya creado. No usa `crypto.randomUUID`: no existe al abrir la caja por HTTP en la red local.
 * @returns UUID v4.
 */
export const newCreateKey = (): string => {
  const bytes = Uint8Array.from(UtilsRandomBytes(16))
  bytes[6] = (bytes[6] & 0x0f) | 0x40
  bytes[8] = (bytes[8] & 0x3f) | 0x80
  const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-')
}
