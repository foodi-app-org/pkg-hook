import * as XLSX from 'xlsx'

import { buildSupplierImportRows, parseSupplierImportFile, suggestSupplierColumns, SUPPLIER_IMPORT_FIELDS, supplierImportKey } from './file'

const fileOf = (name: string, bytes: Uint8Array) => ({ name, size: bytes.length, arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer })
const csv = (text: string) => fileOf('proveedores.csv', new TextEncoder().encode(text))

describe('suggestSupplierColumns', () => {
  it('reconoce los encabezados de la plantilla oficial', () => {
    // Los mismos títulos de `import-files.ts` del servidor, con su marca de obligatorio.
    const headers = ['Tipo de documento *', 'Número de documento *', 'Nombre o razón social *', 'Nombre comercial', 'Tipo de persona', 'Contacto', 'Teléfono', 'Correo', 'Dirección', 'Municipio', 'Departamento',
      'Plazo de pago (días)', 'Responsable de IVA', 'Responsable de INC', 'Gran contribuyente', 'Autorretenedor', 'Régimen SIMPLE', 'Obligado a facturar', 'Notas', 'Dígito de verificación']
    const mapping = suggestSupplierColumns(headers)
    expect(mapping).not.toContain(null)
    expect(new Set(mapping).size).toBe(SUPPLIER_IMPORT_FIELDS.length)
  })
  it('reconoce los de otros sistemas y no repite un campo', () => {
    expect(suggestSupplierColumns(['NIT', 'DV', 'RAZON_SOCIAL', 'Celular', 'E-mail', 'Ciudad', 'Días de crédito', 'Saldo'])).toEqual(['docNumber', 'dv', 'name', 'phone', 'email', 'municipality', 'paymentTermDays', null])
  })
})

describe('un dato repartido en varias columnas', () => {
  const rowOf = (headers: string[], cells: string[]) => buildSupplierImportRows({ headers, rows: [cells], rowNumbers: [2] }, suggestSupplierColumns(headers))[0]
  it('une nombres y apellidos; razón social manda y el nombre la cubre si está vacía; el celular cubre al teléfono', () => {
    expect(rowOf(['NIT', 'Nombres', 'Apellidos'], ['1', 'Juan', 'Pérez Ruiz'])).toMatchObject({ name: 'Juan Pérez Ruiz' })
    const headers = ['NIT', 'Razón social', 'Primer nombre', 'Primer apellido', 'Teléfono', 'Celular']
    expect(rowOf(headers, ['1', 'Uno SAS', 'Ana', 'Gil', '601', '300'])).toMatchObject({ name: 'Uno SAS', phone: '601' })
    expect(rowOf(headers, ['1', '', 'Ana', 'Gil', '', '300'])).toMatchObject({ name: 'Ana Gil', phone: '300' })
  })
  it('dos columnas con el mismo encabezado no se unen; los apellidos se agregan al nombre del proveedor', () => {
    expect(rowOf(['NIT', 'Nombre', 'Telefono', 'Nombre'], ['1', 'Andina', '300', 'Carlos'])).toEqual({ rowNumber: 2, docNumber: '1', name: 'Andina', phone: '300' })
    expect(rowOf(['NIT', 'Nombre del proveedor', 'Apellidos'], ['1', 'Juan', 'Pérez'])).toMatchObject({ name: 'Juan Pérez' })
    expect(rowOf(['NIT', 'Nombre completo', 'Apellidos'], ['1', 'Juan Pérez', 'Pérez'])).toMatchObject({ name: 'Juan Pérez' })
  })
  it('no confunde columnas de otro significado', () => {
    expect(suggestSupplierColumns(['IVA', 'Crédito', 'Forma de pago', 'Vendedor'])).toEqual([null, null, null, null])
  })
})

describe('parseSupplierImportFile', () => {
  it('una hoja que se declara entera (A1:XFD1048576) con dos filas se lee al instante', async () => {
    const book = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([['NIT', 'Nombre'], ['900373115', 'Uno']]), 'Hoja1')
    // La librería no escribe una dimensión falsa: se cambia dentro del archivo, como lo dejan otros programas.
    const zip = XLSX.CFB.read(new Uint8Array(XLSX.write(book, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer), { type: 'array' })
    const entry = XLSX.CFB.find(zip, '/xl/worksheets/sheet1.xml')!
    const xml = new TextDecoder().decode(Uint8Array.from(entry.content as unknown as number[])).replace(/<dimension ref="[^"]*"/, '<dimension ref="A1:XFD1048576"')
    expect(xml).toContain('XFD1048576')
    entry.content = new TextEncoder().encode(xml) as unknown as typeof entry.content; entry.size = xml.length
    const parsed = await parseSupplierImportFile(fileOf('p.xlsx', Uint8Array.from(XLSX.CFB.write(zip, { type: 'array', fileType: 'zip' }) as number[])))
    expect(parsed.rows).toEqual([['900373115', 'Uno']])
  })
  it('lee Excel con título encima, conserva el NIT como texto y la fila real', async () => {
    const book = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([['Mi negocio'], [], ['NIT', 'Razón social', 'Ciudad'], [900373115, 'Uno SAS', 'Cali'], [], ['800.197.268-4', 'Dos', '']]), 'Hoja1')
    const parsed = await parseSupplierImportFile(fileOf('p.xlsx', new Uint8Array(XLSX.write(book, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer)))
    expect(buildSupplierImportRows(parsed, suggestSupplierColumns(parsed.headers))).toEqual([
      { rowNumber: 4, docNumber: '900373115', name: 'Uno SAS', municipality: 'Cali' }, { rowNumber: 6, docNumber: '800.197.268-4', name: 'Dos' }
    ])
  })
  it('habla de proveedores en los errores y avisos, y limita a 5.000', async () => {
    await expect(parseSupplierImportFile(csv('NIT;Nombre\r\n'))).rejects.toMatchObject({ code: 'NO_ROWS', message: expect.stringContaining('proveedor') })
    await expect(parseSupplierImportFile(csv(`NIT;Nombre\n${'900373115;Uno\n'.repeat(5001)}`))).rejects.toMatchObject({ code: 'TOO_MANY_ROWS', message: expect.stringContaining('5.000') })
    expect((await parseSupplierImportFile(csv('NIT;Nombre\n9,00E+08;Uno\n'))).warnings.join()).not.toContain('barras')
  })
  it('la clave depende del contenido y de la asociación, y no se confunde con la de productos', async () => {
    const parsed = await parseSupplierImportFile(csv('NIT;Nombre\n900373115;Uno\n'))
    expect(supplierImportKey(parsed, ['docNumber', 'name'])).toMatch(/^simp-[0-9a-f]{16}-1$/)
    expect(supplierImportKey(parsed, ['docNumber', 'name'])).not.toBe(supplierImportKey(parsed, ['docNumber', null]))
  })
})
