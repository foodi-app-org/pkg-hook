import { ProductUpload } from '..'
import { EXCEL_TAX_PERCENT_HEADERS, readExcelTaxCode, TAX_CODES } from '../../useTaxes/helpers'

export const validateProductDataExcel = (
  product: ProductUpload,
  productIndex: number,
  validTaxCodes: readonly string[] = TAX_CODES
) => {
  const expectedHeaders = [
    {
      name: 'NOMBRE',
      required: true,
      types: ['string']
    },
    {
      name: 'PRECIO_AL_PUBLICO',
      required: false,
      types: ['number', 'string']
    },
    {
      name: 'VALOR_DE_COMPRA',
      required: false,
      types: ['number', 'string']
    },
    {
      name: 'CANTIDAD',
      required: true,
      types: ['number']
    },
    {
      name: 'DESCRIPCION',
      required: true,
      types: ['string']
    },
    {
      name: 'DESCUENTO',
      required: false,
      types: ['number', 'string']
    },
    {
      name: 'CATEGORIA',
      required: false,
      types: ['string']
    },
    {
      name: 'CODIGO_DE_BARRAS',
      required: false,
      types: ['string', 'number']
    },
    // vat legacy: 'IMPUESTO (%)' (plantilla) y 'TAX (%)' son alias.
    ...EXCEL_TAX_PERCENT_HEADERS.map(name => ({
      name,
      required: false,
      types: ['number', 'string']
    }))
  ]

  const errors: string[] = []

  // Validar encabezados requeridos y tipos
  expectedHeaders.forEach(({ name, required, types }) => {
    const value = product[name]

    if (required && (value === undefined || value === null)) {
      errors.push(`Producto ${productIndex + 1}: Falta la columna requerida: ${name}.`)
    } else if (value !== undefined && value !== null) {
      const isValidType = types.some(type => {
        if (type === 'number') {
          return typeof value === 'number' && !isNaN(value)
        }
        return typeof value === type
      })

      if (!isValidType) {
        errors.push(`Producto ${productIndex + 1}: El campo ${name} debe ser de tipo ${types.join(' o ')}.`)
      }
    }
  })

  // Categoría fiscal opcional: debe ser un código del catálogo.
  const taxCode = readExcelTaxCode(product as unknown as Record<string, unknown>)
  if (taxCode !== null && !validTaxCodes.includes(taxCode)) {
    errors.push(`Producto ${productIndex + 1}: CATEGORÍA IMPUESTO "${taxCode}" no es válida. Usa: ${validTaxCodes.join(', ')}.`)
  }

  return errors // Retorna todos los errores encontrados
}
