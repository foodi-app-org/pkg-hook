import type { DeliveryMethod } from './types'

/** True when the active catalog differs in membership, order or any field (revision, fee, mode...). */
export function catalogChanged (current: readonly DeliveryMethod[], next: readonly DeliveryMethod[]): boolean {
  return JSON.stringify(current) !== JSON.stringify(next)
}
