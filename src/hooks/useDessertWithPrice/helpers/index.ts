type ExtraItem = {
  extraName?: string
  extraPrice?: number | string
  exState?: boolean
  forEdit?: boolean
  manageStock?: boolean
  stock?: number
  [key: string]: any
}

type LineItem = {
  error?: boolean
  messageError?: string
  [key: string]: any
}

type LineItemsState = {
  Lines: LineItem[]
  [key: string]: any
}

type CheckNumberRangeItem = {
  index: number
  item: ExtraItem
}

export const transformData = (dataExtra: ExtraItem[]): ExtraItem[] => {
  const transformedData = dataExtra?.map((item: ExtraItem) => {
    return {
      extraName: item.extraName || '',
      extraPrice: item?.extraPrice?.toString() || '',
      exState: Boolean(item.exState),
      manageStock: Boolean(item.manageStock),
      stock: Number(item.stock) || 1,
      forEdit: true,
      ...item
    }
  })

  return transformedData
}

const units = (value: unknown): number => Math.max(0, Math.trunc(Number(value)) || 0)

/**
 * La línea muestra lo mismo que la última lectura del servidor: esa lectura es la que vio la persona.
 * @param line Línea del editor.
 * @param read Última lectura del servidor.
 * @returns `true` si coinciden.
 */
export const matchesRead = (line: ExtraItem, read: ExtraItem): boolean =>
  String(line.extraName ?? '') === String(read.extraName ?? '') &&
  Number(line.extraPrice ?? 0) === Number(read.extraPrice ?? 0) &&
  Boolean(line.manageStock) === Boolean(read.manageStock) &&
  units(line.stock) === units(read.stock)

/**
 * Variables para guardar un complemento: solo lo que cambió, con el valor que vio quien edita. La existencia sin
 * cambios no viaja: enviar la vieja volvería a ingresar lo que se vendió mientras tanto.
 * @param exPid Complemento.
 * @param line Línea del editor.
 * @param read Lectura del servidor sobre la que se editó; sin ella se envía todo.
 * @returns Variables de la mutación.
 */
export const buildExtraEdit = (exPid: string, line: ExtraItem, read?: ExtraItem) => {
  const manageStock = Boolean(line.manageStock)
  const stock = units(line.stock)
  const stockChanged = !read || stock !== units(read.stock)
  return {
    exPid,
    ...(!read || line.extraName !== read.extraName ? { extraName: line.extraName, ...(read ? { expectedName: read.extraName } : {}) } : {}),
    ...(!read || Number(line.extraPrice) !== Number(read.extraPrice) ? { extraPrice: Number(line.extraPrice), ...(read ? { expectedPrice: Number(read.extraPrice ?? 0) } : {}) } : {}),
    ...(!read || manageStock !== Boolean(read.manageStock) ? { manageStock } : {}),
    ...(manageStock && stockChanged ? { stock, ...(read ? { expectedStock: units(read.stock) } : {}) } : {})
  }
}

export const MAX_INTEGER = 999999999999.99

export const isWithinRange = (num: number): boolean => {
  // Verificar si el número está dentro del rango permitido.
  return num >= MAX_INTEGER
}

export const findNumbersExceedingRange = (arr: ExtraItem[]): { index: number; item: ExtraItem }[] => {
  return arr.reduce((acc: { index: number; item: ExtraItem }[], item: ExtraItem, index: number) => {
    const extraPrice = typeof item.extraPrice === 'number'
      ? item.extraPrice
      : Number.parseFloat(
          (item.extraPrice as string).replaceAll('.', '')
        )
    if (isWithinRange(extraPrice)) {
      acc.push({ index, item })
    }
    return acc
  }, [])
}

type UpdateErrorFieldByIndexParams = {
  setLine: (array: any) => any
  checkNumberRange: CheckNumberRangeItem[]
}

/**
 * Determina si una línea tiene campos requeridos vacíos (nombre o precio).
 *
 * @param item - Línea de complemento a validar.
 * @returns `true` cuando falta el nombre o el precio.
 */
export const hasEmptyRequiredFields = (item: ExtraItem): boolean => {
  const nameEmpty =
    item?.extraName === undefined ||
    item?.extraName === null ||
    String(item.extraName).trim() === ''

  const priceRaw = item?.extraPrice
  const priceEmpty =
    priceRaw === undefined ||
    priceRaw === null ||
    String(priceRaw).trim() === '' ||
    Number.isNaN(Number(priceRaw))

  return nameEmpty || priceEmpty
}

/** Límites del nombre; deben coincidir con el validador Joi del backend (product-extra.validator). */
export const EXTRA_NAME_MIN_LENGTH = 2
export const EXTRA_NAME_MAX_LENGTH = 255

/**
 * Valida la longitud del nombre de un complemento no vacío.
 *
 * @param name - Nombre del complemento.
 * @returns El mensaje de error, o `null` cuando la longitud es válida o está vacío.
 */
export const getExtraNameLengthError = (name: unknown): string | null => {
  const raw = String(name ?? '')
  const trimmed = raw.trim()
  if (trimmed === '') return null
  if (trimmed.length < EXTRA_NAME_MIN_LENGTH) {
    return `El nombre debe tener al menos ${EXTRA_NAME_MIN_LENGTH} caracteres`
  }
  if (raw.length > EXTRA_NAME_MAX_LENGTH) {
    return `El nombre no puede superar ${EXTRA_NAME_MAX_LENGTH} caracteres`
  }
  return null
}

/**
 * Indica si alguna línea por crear (sin `exPid`) tiene un nombre de longitud inválida.
 *
 * @param lines - Líneas de complementos.
 * @returns `true` cuando al menos una línea nueva incumple la longitud.
 */
export const hasInvalidExtraNameLength = (lines: ExtraItem[] = []): boolean => {
  return lines.some(line => !line?.exPid && getExtraNameLengthError(line?.extraName) !== null)
}

/**
 * Marca cada línea con los campos vacíos como requerida (`error`) y guarda el
 * detalle por campo (`errorName` / `errorPrice`) para que la UI resalte el
 * input correcto. Las líneas válidas se limpian de errores previos.
 *
 * @param setLine - Setter del estado de LineItems.
 * @returns Los índices de las líneas con campos vacíos.
 */
export const markEmptyRequiredFields = (
  setLine: (array: any) => any
): number[] => {
  const invalidIndexes: number[] = []

  setLine((prevLineItems: LineItemsState) => {
    const updatedLines = prevLineItems.Lines.map(
      (line: LineItem, index: number) => {
        const nameEmpty =
          line?.extraName === undefined ||
          line?.extraName === null ||
          String(line.extraName).trim() === ''

        const priceRaw = line?.extraPrice
        const priceEmpty =
          priceRaw === undefined ||
          priceRaw === null ||
          String(priceRaw).trim() === '' ||
          Number.isNaN(Number(priceRaw))

        if (nameEmpty || priceEmpty) {
          invalidIndexes.push(index)

          return {
            ...line,
            error: true,
            errorName: nameEmpty,
            errorPrice: priceEmpty,
            messageError: 'Este campo es obligatorio'
          }
        }

        // Solo las líneas nuevas se envían al backend, que aplica el mismo límite.
        const nameLengthError = line?.exPid
          ? null
          : getExtraNameLengthError(line?.extraName)

        if (nameLengthError !== null) {
          invalidIndexes.push(index)

          return {
            ...line,
            error: true,
            errorName: true,
            errorPrice: false,
            messageError: nameLengthError
          }
        }

        return {
          ...line,
          error: false,
          errorName: false,
          errorPrice: false,
          messageError: ''
        }
      }
    )

    return { ...prevLineItems, Lines: updatedLines }
  })

  return invalidIndexes
}

export const updateErrorFieldByIndex = ({
  setLine,
  checkNumberRange
}: UpdateErrorFieldByIndexParams): void => {
  setLine((prevLineItems: LineItemsState) => {
    // Crea una copia del estado anterior de LineItems
    const updatedLineItems = { ...prevLineItems }

    // Utiliza map para iterar sobre cada elemento en checkNumberRange
    const updatedLines = updatedLineItems.Lines.map((line: LineItem, index: number) => {
      // Verifica si el índice está dentro del rango de LineItems.Lines
      if (checkNumberRange.some((item: CheckNumberRangeItem) => item.index === index)) {
        // Crea una copia del elemento actual
        const updatedLine = { ...line }

        // Actualiza el campo 'error' del elemento a true
        updatedLine.error = true
        updatedLine.messageError = 'El precio no puede ser mayor a 999999999999.99'

        // Devuelve el elemento actualizado
        return updatedLine
      }

      // Si el índice no está en checkNumberRange, devuelve el elemento sin cambios
      return line
    })

    // Actualiza el array Lines en el estado de LineItems con los elementos actualizados
    return { ...updatedLineItems, Lines: updatedLines }
  })
}
