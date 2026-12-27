/**
 * Unidad de medida vigente para una línea. Se copia solo donde también se renueva `unitPrice` (agregar y refrescar):
 * cambiar la cantidad conserva el precio unitario de la línea, y con él su unidad.
 * @param product producto del catálogo.
 * @returns el campo a copiar en la línea; vacío si el catálogo no lo informa (la línea conserva el suyo).
 */
export const freshMeasureUnit = (product: unknown): { measureUnit?: string | null } => {
  const unit = (product as { measureUnit?: string | null } | null | undefined)?.measureUnit
  return unit === undefined ? {} : { measureUnit: unit }
}
