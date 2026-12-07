import type { CashRegister } from './types'

export type AdoptableRegister = Pick<CashRegister, 'id' | 'active' | 'availability'>

const isOwnShift = (register: AdoptableRegister): boolean => register.active && register.availability === 'OWN_SHIFT'

/**
 * The operator's own shift may have been opened elsewhere (cash page, another window): the POS
 * follows it unless a register was picked by hand here. The server decides OWN_SHIFT
 * (session opened by this actor).
 * @param registers - Registers as answered by the server.
 * @param selectedId - Register currently selected in the POS ('' when none).
 * @param manual - The current selection was made by hand in this POS.
 * @returns Id of the register to adopt, or null to keep the current selection.
 */
export function ownShiftRegisterToAdopt (registers: readonly AdoptableRegister[], selectedId: string, manual: boolean): string | null {
  const own = registers.find(isOwnShift)
  if (own === undefined || own.id === selectedId) return null
  if (manual && selectedId) return null
  if (registers.some(register => register.id === selectedId && isOwnShift(register))) return null

  return own.id
}
