/**
 * Regla de selección de una lista de adicionales ("Salsas", "Toppings"...).
 *
 * Una sola regla para admin, POS y tienda: `min <= elegidas <= max`.
 * - `min = 0`  → lista opcional.
 * - `min >= 1` → lista obligatoria (`required = 1`, se conserva por compatibilidad).
 * El número de opciones CREADAS en la lista no tiene tope: "elige 1 de 5" es válido.
 */

export interface SelectionRule {
  min: number
  max: number
  required: boolean
}

export interface OptionalGroupLike {
  OptionalProName?: string | null
  numbersOptionalOnly?: number | string | null
  numbersOptionalMin?: number | string | null
  required?: number | boolean | string | null
  ExtProductFoodsSubOptionalAll?: Array<{ check?: boolean | null } | null> | null
}

const toInt = (value: unknown): number | null => {
  if (value === null || value === undefined || value === '') return null
  const parsed = Number(value)
  return Number.isFinite(parsed) ? Math.trunc(parsed) : null
}

const isTruthyFlag = (value: unknown): boolean =>
  value === true || value === 1 || value === '1' || value === 'true'

/**
 * Normaliza la regla. Si falta `min` se infiere de `required` (datos antiguos).
 * @param input
 * @param input.min
 * @param input.max
 * @param input.required
 * @returns Regla normalizada.
 */
export const resolveSelectionRule = (input: {
  min?: unknown
  max?: unknown
  required?: unknown
}): SelectionRule => {
  const max = Math.max(1, toInt(input.max) ?? 1)
  // required=1 con mínimo 0 es un dato antiguo (antes de la columna): mínimo 1.
  const fallbackMin = isTruthyFlag(input.required) ? 1 : 0
  const min = Math.min(max, Math.max(fallbackMin, toInt(input.min) ?? fallbackMin))
  return { min, max, required: min >= 1 }
}

/**
 * Regla de un grupo tal como lo devuelve la API.
 * @param group
 * @returns Regla del grupo.
 */
export const ruleFromGroup = (group: OptionalGroupLike): SelectionRule =>
  resolveSelectionRule({
    min: group.numbersOptionalMin,
    max: group.numbersOptionalOnly,
    required: group.required
  })

const plural = (count: number): string => (count === 1 ? 'opción' : 'opciones')

/**
 * Texto para el cliente: "Elige 1", "Elige entre 1 y 3", "Elige hasta 3".
 * @param root0
 * @param root0.min
 * @param root0.max
 * @returns Texto para mostrar al cliente.
 */
export const describeSelectionRule = ({ min, max }: Pick<SelectionRule, 'min' | 'max'>): string => {
  if (min === 0) return `Elige hasta ${max} ${plural(max)}.`
  if (min === max) return `Elige ${min} ${plural(min)}.`
  return `Elige entre ${min} y ${max} opciones.`
}

/**
 * Error de selección del cliente o null si es válida.
 * @param name
 * @param selected
 * @param root0
 * @param root0.min
 * @param root0.max
 * @returns Mensaje de error o null.
 */
export const getSelectionError = (
  name: string,
  selected: number,
  { min, max }: Pick<SelectionRule, 'min' | 'max'>
): string | null => {
  if (selected < min) {
    return `Elige al menos ${min} ${plural(min)} en «${name}».`
  }
  if (selected > max) {
    return `Puedes elegir máximo ${max} ${plural(max)} en «${name}».`
  }
  return null
}

const countChecked = (group: OptionalGroupLike): number =>
  (group.ExtProductFoodsSubOptionalAll ?? []).filter(sub => sub?.check === true).length

export interface SelectionCheckOptions {
  /** false en el POS: el mínimo es solo un aviso, no bloquea. */
  enforceMinimum?: boolean
}

/**
 * Primer error de selección en los grupos (con sus opciones marcadas).
 * @param groups
 * @param root0
 * @param root0.enforceMinimum
 * @returns Mensaje de error o null.
 */
export const findSelectionError = (
  groups: readonly OptionalGroupLike[] | null | undefined,
  { enforceMinimum = true }: SelectionCheckOptions = {}
): string | null => {
  if (!Array.isArray(groups)) return null
  for (const group of groups) {
    if (!group || (group.ExtProductFoodsSubOptionalAll ?? []).length === 0) continue
    const rule = ruleFromGroup(group)
    const error = getSelectionError(
      group.OptionalProName ?? 'la lista',
      countChecked(group),
      enforceMinimum ? rule : { ...rule, min: 0 }
    )
    if (error) return error
  }
  return null
}

/**
 * ¿Se puede marcar una opción más en este grupo?
 * @param group
 * @returns true si aún no llega al máximo.
 */
export const canSelectMore = (group: OptionalGroupLike): boolean =>
  countChecked(group) < ruleFromGroup(group).max

/**
 * Configuración del admin: una lista necesita al menos `max(1, min)` opciones
 * creadas para que el cliente pueda cumplir el mínimo.
 * @param name
 * @param optionsCount
 * @param root0
 * @param root0.min
 * @returns Mensaje de error o null.
 */
export const getListSetupError = (
  name: string,
  optionsCount: number,
  { min }: Pick<SelectionRule, 'min'>
): string | null => {
  const needed = Math.max(1, min)
  if (optionsCount >= needed) return null
  return optionsCount === 0
    ? `Agrega opciones a «${name}».`
    : `«${name}» necesita al menos ${needed} ${plural(needed)} para cumplir el mínimo.`
}

/**
 * Marca/desmarca una opción respetando el máximo del grupo.
 * - Desmarcar siempre se permite.
 * - Con máximo 1 se comporta como radio: reemplaza la opción elegida.
 * - Con máximo > 1 lleno: no cambia nada y devuelve `blocked = true`.
 * @param group
 * @param subIndex
 * @returns Opciones actualizadas y si el cambio fue bloqueado.
 */
export const toggleWithinRule = <S extends { check?: boolean | null }>(
  group: OptionalGroupLike & { ExtProductFoodsSubOptionalAll?: Array<S | null> | null },
  subIndex: number
): { subs: Array<S | null>, blocked: boolean } => {
  const subs = [...(group.ExtProductFoodsSubOptionalAll ?? [])]
  const current = subs[subIndex]
  if (!current) return { subs, blocked: false }

  if (current.check === true) {
    subs[subIndex] = { ...current, check: false }
    return { subs, blocked: false }
  }

  const { max } = ruleFromGroup(group)
  if (countChecked(group) < max) {
    subs[subIndex] = { ...current, check: true }
    return { subs, blocked: false }
  }

  if (max === 1) {
    return {
      subs: subs.map((sub, index) => (sub ? { ...sub, check: index === subIndex } : sub)),
      blocked: false
    }
  }

  return { subs, blocked: true }
}
