import * as XLSX from 'xlsx'

import {
  buildImportRows,
  invalidQuantityRows,
  parseProductImportFile,
  ProductImportFileError,
  type ProductImportFileSource,
  productImportKey,
  suggestColumnMapping
} from './file'

const fileOf = (name: string, bytes: Uint8Array, size = bytes.length): ProductImportFileSource => ({
  name,
  size,
  arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer
})
const textFile = (name: string, text: string) => fileOf(name, new TextEncoder().encode(text))
const workbookFile = (name: string, sheet: XLSX.WorkSheet, extra?: XLSX.WorkSheet) => {
  const book = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(book, sheet, 'Productos')
  if (extra) {XLSX.utils.book_append_sheet(book, extra, 'Listas')}
  return fileOf(name, new Uint8Array(XLSX.write(book, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer))
}
const errorCode = async (file: ProductImportFileSource) => {
  try {
    await parseProductImportFile(file)
    return null
  } catch (error) {
    return error instanceof ProductImportFileError ? error.code : 'UNEXPECTED'
  }
}

describe('parseProductImportFile', () => {
  it('lee CSV con punto y coma y coma decimal sin convertir montos', async () => {
    const parsed = await parseProductImportFile(textFile('productos.csv', 'Nombre;Precio;Costo;Cantidad\r\nArroz;1.250,50;900,25;5\r\n\r\n"Café; molido";3500;2000;2\r\n'))
    expect(parsed.headers).toEqual(['Nombre', 'Precio', 'Costo', 'Cantidad'])
    expect(parsed.rows).toEqual([['Arroz', '1.250,50', '900,25', '5'], ['Café; molido', '3500', '2000', '2']])
    expect(parsed.rowNumbers).toEqual([2, 4])
    expect(parsed.sheetName).toBeNull()
    expect(parsed.warnings).toEqual([])
  })

  it.each([',', '\t', '|'])('detecta el separador %j', async separator => {
    const parsed = await parseProductImportFile(textFile('p.csv', ['Nombre', 'Código', 'Precio'].join(separator) + '\n' + ['Pan', '0012', '500'].join(separator)))
    expect(parsed.headers).toEqual(['Nombre', 'Código', 'Precio'])
    expect(parsed.rows).toEqual([['Pan', '0012', '500']])
  })

  it('lee UTF-8 con BOM y conserva comillas escapadas y saltos de línea en una celda', async () => {
    const parsed = await parseProductImportFile(textFile('p.csv', '﻿Nombre,Nota\n"Jabón ""Rey""","línea 1\nlínea 2"\n'))
    expect(parsed.headers).toEqual(['Nombre', 'Nota'])
    expect(parsed.rows).toEqual([['Jabón "Rey"', 'línea 1\nlínea 2']])
  })

  it('usa Windows-1252 cuando el archivo no es UTF-8 válido y avisa', async () => {
    // «Categoría;Nombre\nLácteos;Piña» en Windows-1252: í=0xED, á=0xE1, ñ=0xF1.
    const bytes = Uint8Array.from([...'Categor'].map(c => c.charCodeAt(0)).concat(0xED, ...[...'a;Nombre\nL'].map(c => c.charCodeAt(0)), 0xE1, ...[...'cteos;Pi'].map(c => c.charCodeAt(0)), 0xF1, 0x61))
    const parsed = await parseProductImportFile(fileOf('ventas.csv', bytes))
    expect(parsed.headers).toEqual(['Categoría', 'Nombre'])
    expect(parsed.rows).toEqual([['Lácteos', 'Piña']])
    expect(parsed.warnings.join(' ')).toMatch(/UTF-8/)
  })

  it('conserva ceros iniciales y números largos en xlsx', async () => {
    const sheet = XLSX.utils.aoa_to_sheet([['Nombre', 'Código de barras', 'Precio', 'Cantidad'], ['Leche', '0007501234567', 1500.67, 5]])
    // Código como número con formato de ceros y otro largo que Excel muestra en notación científica.
    XLSX.utils.sheet_add_aoa(sheet, [['Pan', 7501234567, 2000, 3], ['Queso', 7501234567890123, 9800.5, 1]], { origin: 'A3' })
    sheet.B3.z = '0000000000000'
    const parsed = await parseProductImportFile(workbookFile('productos.xlsx', sheet, XLSX.utils.aoa_to_sheet([['Categorías'], ['Bebidas']])))
    expect(parsed.sheetName).toBe('Productos')
    expect(parsed.rows).toEqual([
      ['Leche', '0007501234567', '1500.67', '5'],
      ['Pan', '0007501234567', '2000', '3'],
      ['Queso', '7501234567890123', '9800.5', '1']
    ])
    expect(parsed.rowNumbers).toEqual([2, 3, 4])
    expect(parsed.warnings.join(' ')).toMatch(/2 hojas/)
  })

  it('rechaza archivos vacíos, sin encabezados, sin filas, de otro tipo o demasiado grandes', async () => {
    expect(await errorCode(fileOf('vacio.csv', new Uint8Array(0)))).toBe('EMPTY')
    expect(await errorCode(textFile('blanco.csv', '\n\n ; ;\n'))).toBe('EMPTY')
    expect(await errorCode(workbookFile('vacio.xlsx', XLSX.utils.aoa_to_sheet([])))).toBe('EMPTY')
    expect(await errorCode(textFile('sin-encabezados.csv', '7501234567;1500;5\n7501234568;2500;2\n'))).toBe('NO_HEADERS')
    expect(await errorCode(textFile('solo-encabezados.csv', 'Nombre;Precio\n'))).toBe('NO_ROWS')
    expect(await errorCode(textFile('productos.pdf', 'Nombre\nArroz'))).toBe('UNSUPPORTED_TYPE')
    expect(await errorCode(fileOf('grande.csv', new TextEncoder().encode('Nombre\nArroz'), 10 * 1024 * 1024 + 1))).toBe('TOO_LARGE')
    expect(await errorCode(textFile('muchos.csv', 'Nombre\n' + 'Arroz\n'.repeat(20_001)))).toBe('TOO_MANY_ROWS')
    expect(await errorCode(fileOf('danado.xlsx', Uint8Array.from([0x50, 0x4B, 0x03, 0x04, 1, 2, 3])))).toBe('UNREADABLE')
  })

  it('un Excel dañado o una página guardada como .xls piden abrirlo y guardarlo de nuevo', async () => {
    for (const text of ['no soy un excel', '<html><table><tr><td>Nombre;Precio</td></tr></table></html>', 'Nombre;Precio\u0001\u0002\nPan;5']) {
      expect(await errorCode(textFile('inventario.xlsx', text))).toBe('UNREADABLE')
    }
    const whole = new Uint8Array(await workbookFile('ok.xlsx', XLSX.utils.aoa_to_sheet([['Nombre', 'Precio'], ['Pan', 5]])).arrayBuffer())
    expect(await errorCode(fileOf('cortado.xlsx', whole.slice(0, Math.floor(whole.length / 2))))).toBe('UNREADABLE')
    // Un CSV con extensión de Excel se sigue leyendo.
    expect(await errorCode(textFile('texto.xlsx', 'Nombre;Precio\nPan;5\n'))).toBeNull()
  })

  it('con títulos encima busca la fila de encabezados y conserva el número real de cada fila', async () => {
    const sheet = XLSX.utils.aoa_to_sheet([['INVENTARIO TIENDA LA 14'], ['Corte', '21/12/2026'], [], ['PRODUCTO', 'COSTO UND', 'PRECIO VENTA', 'CANT.'], ['Pan', 300, 500, 4]])
    const parsed = await parseProductImportFile(workbookFile('titulo.xlsx', sheet))
    expect(parsed).toMatchObject({ headers: ['PRODUCTO', 'COSTO UND', 'PRECIO VENTA', 'CANT.'], rows: [['Pan', '300', '500', '4']], rowNumbers: [5] })
    expect(parsed.warnings).toEqual(['Los nombres de las columnas están en la fila 4. Lo que hay encima no se importa.'])
    expect(suggestColumnMapping(parsed.headers).mapping).toEqual(['name', 'unitCost', 'salePrice', 'quantity'])
    // En CSV el título no decide el separador, aunque traiga comas.
    for (const title of ['Inventario', 'Tienda La 14, sede norte, 2026']) {
      expect(await parseProductImportFile(textFile('titulo.csv', `${title}\nNombre;Precio;Costo\nPan;1,5;0,5\n`))).toMatchObject({ headers: ['Nombre', 'Precio', 'Costo'], rows: [['Pan', '1,5', '0,5']], rowNumbers: [3] })
    }
  })

  it('sin encabezados reconocidos conserva la primera fila y no avisa', async () => {
    expect(await parseProductImportFile(textFile('otro.csv', 'Uno;Dos\nPan;500\n'))).toMatchObject({ headers: ['Uno', 'Dos'], rowNumbers: [2], warnings: [] })
  })

  it('acepta exactamente 20.000 filas', async () => {
    const parsed = await parseProductImportFile(textFile('limite.csv', 'Nombre\n' + 'Arroz\n'.repeat(20_000)))
    expect(parsed.rows).toHaveLength(20_000)
  })
})

describe('suggestColumnMapping', () => {
  it('asocia sinónimos sin tildes ni mayúsculas y reporta lo desconocido', () => {
    const headers = ['PRODUCTO', 'Código de Barras', 'SKU', 'Categoría', 'PVP', 'Valor de compra', 'Existencias', 'Proveedor', 'Referencia Proveedor', 'IVA', 'Color', 'Observaciones']
    const suggestion = suggestColumnMapping(headers)
    expect(suggestion.mapping).toEqual(['name', 'barcode', 'sku', 'category', 'salePrice', 'unitCost', 'quantity', 'supplier', 'supplierSku', 'taxCode', null, null])
    expect(suggestion.unknownColumns).toEqual([10, 11])
    // Las columnas de compra (D-01) son opcionales: si el archivo no las trae quedan sin asociar.
    expect(suggestion.missingFields).toEqual(['purchaseTaxCode', 'costIncludesTax', 'supplyType'])
  })

  it('reconoce la plantilla anterior', () => {
    const headers = ['NOMBRE', 'PRECIO_AL_PUBLICO', 'VALOR_DE_COMPRA', 'CANTIDAD', 'DESCRIPCION', 'DESCUENTO', 'CATEGORIA', 'CODIGO_DE_BARRAS', 'IMPUESTO (%)', 'CATEGORÍA IMPUESTO']
    const suggestion = suggestColumnMapping(headers)
    expect(suggestion.mapping).toEqual(['name', 'salePrice', 'unitCost', 'quantity', null, null, 'category', 'barcode', null, 'taxCode'])
    expect(suggestion.unknownColumns).toEqual([4, 5, 8])
    expect(suggestion.missingFields).toEqual(['sku', 'supplier', 'supplierSku', 'purchaseTaxCode', 'costIncludesTax', 'supplyType'])
  })

  it('con encabezados desconocidos no asocia nada y falta el nombre', () => {
    const suggestion = suggestColumnMapping(['Col A', 'Dato 2', 'XYZ'])
    expect(suggestion.mapping).toEqual([null, null, null])
    expect(suggestion.unknownColumns).toEqual([0, 1, 2])
    expect(suggestion.missingFields).toContain('name')
  })

  it('«referencia» sola es el código y «descripción» solo es nombre si no hay otro', () => {
    expect(suggestColumnMapping(['Descripción', 'Referencia', 'Código', 'Precio']).mapping).toEqual(['name', 'barcode', 'sku', 'salePrice'])
  })
})

describe('fila de ejemplo de la plantilla', () => {
  const csv = (text: string) => ({ name: 'p.csv', size: text.length, arrayBuffer: async () => new TextEncoder().encode(text).buffer as ArrayBuffer })

  it('no se importa y se avisa; un producto propio con ese nombre sí', async () => {
    const parsed = await parseProductImportFile(csv('Nombre *;Código de barras;Precio\nGaseosa cola 400 ml;07701234567890;3500\nPan;;500\nGaseosa cola 400 ml;7702004001234;3000\n'))
    expect(parsed.rowNumbers).toEqual([3, 4])
    expect(parsed.warnings).toContain('La fila 2 es el ejemplo de la plantilla y no se importará.')
  })

  it('una plantilla con solo el ejemplo no tiene productos', async () => {
    await expect(parseProductImportFile(csv('Nombre *;Código de barras\nGaseosa cola 400 ml;7701234567890\n'))).rejects.toMatchObject({ code: 'NO_ROWS' })
  })
})

describe('buildImportRows', () => {
  const parsed = {
    fileName: 'p.csv',
    headers: ['Nombre', 'Código', 'Precio', 'Cantidad', 'Nota'],
    rows: [['  Arroz ', '0007501234567', ' 1.250,50 ', '5', 'x'], ['Pan', '', '', '2,5', ''], ['', '', '', '', 'solo nota'], ['Sal', '12', '800', '3.0', '']],
    rowNumbers: [2, 3, 5, 6]
  }
  const mapping = suggestColumnMapping(parsed.headers).mapping

  it('usa la fila real, recorta, no convierte montos y deja la cantidad como entero o null', () => {
    expect(mapping).toEqual(['name', 'sku', 'salePrice', 'quantity', null])
    expect(buildImportRows(parsed, mapping)).toEqual([
      { rowNumber: 2, name: 'Arroz', sku: '0007501234567', salePrice: '1.250,50', quantity: 5 },
      { rowNumber: 3, name: 'Pan', sku: null, salePrice: null, quantity: null, quantityText: '2,5' },
      { rowNumber: 6, name: 'Sal', sku: '12', salePrice: '800', quantity: 3 }
    ])
    expect(invalidQuantityRows(parsed, mapping)).toEqual([3])
  })

  it('la clave es estable para el mismo archivo y cambia con el contenido o la asociación', () => {
    const key = productImportKey(parsed, mapping)
    expect(productImportKey({ ...parsed, rows: parsed.rows.map(row => [...row]) }, [...mapping])).toBe(key)
    expect(productImportKey({ ...parsed, rows: [...parsed.rows.slice(0, 3), ['Sal', '12', '801', '3.0', '']] }, mapping)).not.toBe(key)
    expect(productImportKey(parsed, ['name', 'barcode', 'salePrice', 'quantity', null])).not.toBe(key)
  })
})

describe('impuesto de compra (D-01)', () => {
  it('un .xlsx real con «IVA de compra» y «Costo incluye IVA» llega al servidor separado del impuesto de venta', async () => {
    const sheet = XLSX.utils.aoa_to_sheet([
      ['Nombre', 'Costo unitario', 'Cantidad', 'Proveedor', 'Impuesto', 'IVA de compra', 'Costo incluye IVA'],
      ['Arroz', '11900', '10', 'Andina', 'IVA 19%', 'IVA 5%', 'Sí'],
      ['Frijol', '10000', '4', 'Andina', 'IVA 19%', '', '']
    ])
    const parsed = await parseProductImportFile(workbookFile('compra.xlsx', sheet))
    const { mapping } = suggestColumnMapping(parsed.headers)
    expect(mapping).toEqual(['name', 'unitCost', 'quantity', 'supplier', 'taxCode', 'purchaseTaxCode', 'costIncludesTax'])
    expect(buildImportRows(parsed, mapping)).toEqual([
      { rowNumber: 2, name: 'Arroz', unitCost: '11900', quantity: 10, supplier: 'Andina', taxCode: 'IVA 19%', purchaseTaxCode: 'IVA 5%', costIncludesTax: 'Sí' },
      // Vacío viaja como null: «no declarado», nunca «sin IVA» ni el impuesto de venta.
      { rowNumber: 3, name: 'Frijol', unitCost: '10000', quantity: 4, supplier: 'Andina', taxCode: 'IVA 19%', purchaseTaxCode: null, costIncludesTax: null }
    ])
  })

  it('«IVA» a secas sigue siendo el impuesto de venta', () => {
    expect(suggestColumnMapping(['Nombre', 'IVA']).mapping).toEqual(['name', 'taxCode'])
  })
})

describe('plantilla oficial', () => {
  // Encabezados de la plantilla que entrega el servidor (front-back-server/src/modules/product_imports/application/import-template.ts).
  const TEMPLATE_HEADERS = ['Nombre *', 'Código de barras', 'Código interno (SKU)', 'Categoría', 'Precio de venta', 'Costo', 'Cantidad', 'Proveedor', 'Referencia del proveedor', 'Impuesto', 'IVA de compra', 'Costo incluye IVA', 'Preparado o comprado']
  it('los encabezados de versiones anteriores siguen asociándose', () => {
    expect(suggestColumnMapping(['Nombre *', 'Referencia (SKU)', 'Costo unitario']).mapping).toEqual(['name', 'sku', 'unitCost'])
  })
  it('sus hojas de ayuda no generan advertencias', async () => {
    const book = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([TEMPLATE_HEADERS, ['Pan', '', '', '', '2000', '1000', '3']]), 'Productos')
    XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([['Categorías'], ['Bebidas']]), 'Opciones')
    XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([['Cómo llenar la plantilla']]), 'Instrucciones')
    const parsed = await parseProductImportFile(fileOf('plantilla.xlsx', new Uint8Array(XLSX.write(book, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer)))
    expect(parsed.rows).toHaveLength(1)
    expect(parsed.warnings).toEqual([])
  })
  it('cada columna de la plantilla se asocia sola a su campo (la referencia SKU no se pierde)', () => {
    expect(suggestColumnMapping(TEMPLATE_HEADERS).mapping).toEqual(['name', 'barcode', 'sku', 'category', 'salePrice', 'unitCost', 'quantity', 'supplier', 'supplierSku', 'taxCode', 'purchaseTaxCode', 'costIncludesTax', 'supplyType'])
  })
})
