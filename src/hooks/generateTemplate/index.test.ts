import * as Excel from 'xlsx'

import { downloadBlob } from '../../utils/downloadBlob'

import { GenerateReport } from './index'

jest.mock('../../utils/downloadBlob', () => ({ downloadBlob: jest.fn() }))

it('downloads an Excel file that can be read back', async () => {
  new GenerateReport().GenExcelReport([{ Producto: 'Piña', Precio: 5000 }], 1)

  const [blob, name] = (downloadBlob as jest.Mock).mock.calls[0] as [Blob, string]
  expect(name).toMatch(/^report_.+\.xlsx$/)
  const book = Excel.read(await new Response(blob).arrayBuffer(), { type: 'array' })
  expect(Excel.utils.sheet_to_json(book.Sheets.Hoja1)).toEqual([{ Producto: 'Piña', Precio: 5000 }])
})
