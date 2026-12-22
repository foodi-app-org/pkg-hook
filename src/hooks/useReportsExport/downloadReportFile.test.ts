import { displayReportFileName } from './downloadReportFile'

describe('displayReportFileName', () => {
  it('quita el prefijo técnico de almacenamiento', () => {
    expect(displayReportFileName('1797773577237_8a6ee0f3_Reporte_POS_2026-12-20.xlsx')).toBe('Reporte_POS_2026-12-20.xlsx')
  })
  it('conserva nombres sin prefijo y no deja el nombre vacío', () => {
    expect(displayReportFileName('Reporte_POS_2026-12-20.csv')).toBe('Reporte_POS_2026-12-20.csv')
    expect(displayReportFileName('2026_12_20_ventas.xlsx')).toBe('2026_12_20_ventas.xlsx')
    expect(displayReportFileName('1797773577237_8a6ee0f3_')).toBe('1797773577237_8a6ee0f3_')
  })
})
