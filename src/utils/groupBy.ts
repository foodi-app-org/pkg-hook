/**
 * Groups the items by the text of one of their properties, keeping their order.
 * @param items - Items.
 * @param key - Property; a missing value is grouped under `'undefined'`.
 * @returns Items of each value.
 */
export const groupBy = <T extends object>(items: readonly T[] | null | undefined, key: keyof T): Record<string, T[]> => {
  const groups: Record<string, T[]> = {}
  for (const item of items ?? []) {
    const name = String(item[key])
    // Own keys only: a value such as «constructor» must not find what every object inherits.
    if (Object.hasOwn(groups, name)) groups[name].push(item)
    else Object.defineProperty(groups, name, { value: [item], enumerable: true, writable: true, configurable: true })
  }
  return groups
}
