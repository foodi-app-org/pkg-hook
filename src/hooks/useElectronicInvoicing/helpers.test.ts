import { isFiscalSaleInFlight, toFiscalPartyInput } from './helpers'

import type { FiscalIntent, FiscalParty, FiscalSaleState } from './types'

const intent = (status: FiscalIntent['status']) => ({ status }) as FiscalIntent
const state = (change: Partial<FiscalSaleState>): FiscalSaleState => ({ enabled: true, intent: null, adjustments: [], documents: [], ...change })

describe('estado fiscal en curso', () => {
  it('espera mientras se expide o la DIAN no responde de forma definitiva', () => {
    expect(isFiscalSaleInFlight(state({ intent: intent('PENDING') }))).toBe(true)
    expect(isFiscalSaleInFlight(state({ intent: intent('ISSUED'), adjustments: [intent('PENDING')] }))).toBe(true)
    for (const status of ['READY', 'SENDING', 'UNCERTAIN'] as const) expect(isFiscalSaleInFlight(state({ documents: [{ status } as never] }))).toBe(true)
  })

  it('no consulta sin fin lo que ya terminó, lo que espera a una persona ni lo pendiente con el módulo apagado', () => {
    expect(isFiscalSaleInFlight(null)).toBe(false)
    for (const status of ['ACCEPTED', 'REJECTED'] as const) expect(isFiscalSaleInFlight(state({ intent: intent('ISSUED'), documents: [{ status } as never] }))).toBe(false)
    expect(isFiscalSaleInFlight(state({ intent: intent('BLOCKED') }))).toBe(false)
    expect(isFiscalSaleInFlight(state({ enabled: false, intent: intent('PENDING') }))).toBe(false)
  })
})

describe('toFiscalPartyInput', () => {
  it('envía solo los campos del contrato: sin __typename y con los vacíos en null', () => {
    const party = {
      __typename: 'FiscalParty', person: 'NATURAL', documentCode: '13', documentNumber: ' 123 ', verificationDigit: '', legalName: ' Ana ', tradeName: ' ', responsibilities: ['R-99-PN'], taxScheme: 'ZZ',
      economicActivity: '', email: 'a@b.co', phone: '', address: { __typename: 'FiscalAddress', municipalityCode: '11001', municipality: 'Bogotá', department: 'Bogotá', postalCode: '', line: ' Calle 1 ' }
    } as unknown as FiscalParty

    expect(toFiscalPartyInput(party)).toEqual({
      person: 'NATURAL', documentCode: '13', documentNumber: '123', verificationDigit: null, legalName: 'Ana', tradeName: null, responsibilities: ['R-99-PN'], taxScheme: 'ZZ',
      economicActivity: null, email: 'a@b.co', phone: null, address: { municipalityCode: '11001', municipality: 'Bogotá', department: 'Bogotá', postalCode: null, line: 'Calle 1' }
    })
    expect(toFiscalPartyInput({ ...party, address: null }).address).toBeNull()
  })
})
