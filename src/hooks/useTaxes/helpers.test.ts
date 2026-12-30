import { print } from 'graphql'

import {
  buildProductTaxInput,
  readExcelTaxCode,
  readExcelVat,
  subscribeRefetchOnFocus,
  toPriceIncludesTaxChoice,
  toPriceIncludesTaxInput,
  toTaxCodeInput,
  toTaxReportVariables
} from './helpers'
import { GET_TAX_REPORT } from './queries'

it('el reporte fiscal pide lo vendido sin clasificar con los campos del contrato', () => {
  expect(print(GET_TAX_REPORT).replace(/\s+/g, ' ')).toContain('unclassified { label base lineCount saleCount }')
})

describe('useTaxes/helpers', () => {
  it('mapea herencia (null) vs explícito', () => {
    expect(toTaxCodeInput('')).toBeNull()
    expect(toTaxCodeInput(undefined)).toBeNull()
    expect(toTaxCodeInput(' IVA_19 ')).toBe('IVA_19')
    expect(toPriceIncludesTaxInput('')).toBeNull()
    expect(toPriceIncludesTaxInput(null)).toBeNull()
    expect(toPriceIncludesTaxInput('true')).toBe(true)
    expect(toPriceIncludesTaxInput(false)).toBe(false)
    expect(toPriceIncludesTaxChoice(null)).toBe('')
    expect(toPriceIncludesTaxChoice(true)).toBe('true')
    expect(toPriceIncludesTaxChoice('false')).toBe('false')
  })

  it('buildProductTaxInput siempre envía ambos campos (null = heredar)', () => {
    expect(buildProductTaxInput(undefined)).toEqual({ taxCode: null, priceIncludesTax: null })
    expect(buildProductTaxInput({ taxCode: 'INC_8', priceIncludesTax: 'false' }))
      .toEqual({ taxCode: 'INC_8', priceIncludesTax: false })
  })

  it('lee el vat legacy con ambos encabezados', () => {
    expect(readExcelVat({ 'IMPUESTO (%)': 19 })).toBe(19)
    expect(readExcelVat({ 'TAX (%)': 5 })).toBe(5)
    expect(readExcelVat({ 'IMPUESTO (%)': '', 'TAX (%)': 8 })).toBe(8)
    expect(readExcelVat({})).toBeUndefined()
  })

  it('lee la categoría con o sin tilde, en mayúsculas', () => {
    expect(readExcelTaxCode({ 'CATEGORÍA IMPUESTO': ' iva_19 ' })).toBe('IVA_19')
    expect(readExcelTaxCode({ 'CATEGORIA IMPUESTO': 'INC_8' })).toBe('INC_8')
    expect(readExcelTaxCode({ 'CATEGORÍA IMPUESTO': '' })).toBeNull()
  })
})

describe('toTaxReportVariables', () => {
  it('convierte días civiles de Bogotá a instantes de inicio y fin', () => {
    expect(toTaxReportVariables('2026-11-01', '2026-11-30')).toEqual({
      from: '2026-11-01T00:00:00.000-05:00',
      to: '2026-11-30T23:59:59.999-05:00'
    })
  })

  it('devuelve null con fechas vacías, mal formadas o invertidas', () => {
    expect(toTaxReportVariables('', '2026-11-30')).toBeNull()
    expect(toTaxReportVariables('2026-11-01', undefined)).toBeNull()
    expect(toTaxReportVariables('01/11/2026', '2026-11-30')).toBeNull()
    expect(toTaxReportVariables('2026-11-30', '2026-11-01')).toBeNull()
  })
})

describe('toTaxReportVariables siempre en hora de Colombia (D-1)', () => {
  const realTz = process.env.TZ
  afterEach(() => { process.env.TZ = realTz })
  it('ignora la zona del proceso/comercio: un comercio en México consulta días de Bogotá', () => {
    process.env.TZ = 'America/Mexico_City'
    expect(toTaxReportVariables('2026-11-01', '2026-11-30')).toEqual({ from: '2026-11-01T00:00:00.000-05:00', to: '2026-11-30T23:59:59.999-05:00' })
    expect(Date.parse(String(toTaxReportVariables('2026-11-01', '2026-11-30')?.to))).toBe(Date.parse('2026-12-01T04:59:59.999Z'))
  })
  it('no acepta zona: el contrato es solo (from, to)', () => {
    expect(toTaxReportVariables.length).toBe(2)
  })
})

describe('subscribeRefetchOnFocus (R9.08)', () => {
  const setup = (visibilityState = 'visible') => {
    const win = new EventTarget()
    const doc = Object.assign(new EventTarget(), { visibilityState })
    const refetch = jest.fn(() => Promise.resolve())
    const unsubscribe = subscribeRefetchOnFocus({ window: win, document: doc }, refetch)
    return { win, doc, refetch, unsubscribe }
  }

  it('relee al enfocar la ventana y al volver visible la pestaña', () => {
    const { win, doc, refetch } = setup()
    win.dispatchEvent(new Event('focus'))
    doc.dispatchEvent(new Event('visibilitychange'))
    expect(refetch).toHaveBeenCalledTimes(2)
  })

  it('respeta el limitador: foco y visibilitychange juntos releen una sola vez', () => {
    const win = new EventTarget()
    const doc = Object.assign(new EventTarget(), { visibilityState: 'visible' })
    const refetch = jest.fn(() => Promise.resolve())
    let allowed = true
    subscribeRefetchOnFocus({ window: win, document: doc }, refetch, () => { const ok = allowed; allowed = false; return ok })
    win.dispatchEvent(new Event('focus'))
    doc.dispatchEvent(new Event('visibilitychange'))
    expect(refetch).toHaveBeenCalledTimes(1)
  })

  it('no relee con la pestaña oculta', () => {
    const { doc, refetch } = setup('hidden')
    doc.dispatchEvent(new Event('visibilitychange'))
    expect(refetch).not.toHaveBeenCalled()
  })

  it('tras desuscribir no relee y un refetch fallido no rompe', async () => {
    const win = new EventTarget()
    const doc = Object.assign(new EventTarget(), { visibilityState: 'visible' })
    const refetch = jest.fn(() => Promise.reject(new Error('offline')))
    const unsubscribe = subscribeRefetchOnFocus({ window: win, document: doc }, refetch)
    win.dispatchEvent(new Event('focus'))
    await Promise.resolve()
    unsubscribe()
    win.dispatchEvent(new Event('focus'))
    doc.dispatchEvent(new Event('visibilitychange'))
    expect(refetch).toHaveBeenCalledTimes(1)
  })
})
