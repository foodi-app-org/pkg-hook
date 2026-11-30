/**
 * Validates and filters modules based on the "read" permission.
 * A module stays if its own view is readable or if any of its submodules is.
 * Never throws: malformed modules, submodules or permissions are ignored.
 */

/**
 * Accepted permission shapes per view:
 * - `['read', 'update']` (actions list)
 * - `true` (full access)
 * - `{ read: true }` (actions map)
 */
type PermissionValue = string[] | boolean | Record<string, boolean> | null | undefined
type PermissionMap = Record<string, PermissionValue>

interface SubModule {
  view?: string | null
  [key: string]: any
}

interface Module {
  view?: string | null
  subModules?: SubModule[] | null
  [key: string]: any
}

/**
 * Whether `view` has the "read" action, whatever shape the permission has.
 * @param permissions - Permissions map keyed by view.
 * @param view - View name.
 * @returns True when the view can be read.
 */
export const canReadView = (permissions: PermissionMap, view?: string | null): boolean => {
  if (typeof view !== 'string' || view === '') return false
  const value = permissions[view]
  if (value === true) return true
  if (Array.isArray(value)) return value.includes('read')
  if (value !== null && typeof value === 'object') return value.read === true
  return false
}

export const validateModules = (
  modules: Module[] = [],
  permissions: PermissionMap = {}
): Module[] => {
  if (!Array.isArray(modules) || modules.length <= 0) return []
  const safePermissions: PermissionMap = permissions !== null && typeof permissions === 'object' ? permissions : {}

  return modules.reduce<Module[]>((acc, module) => {
    if (module === null || typeof module !== 'object') return acc

    const subModules = Array.isArray(module.subModules) ? module.subModules : []
    const validSubModules = subModules.filter((subModule) =>
      subModule !== null && typeof subModule === 'object' && canReadView(safePermissions, subModule.view)
    )

    if (!canReadView(safePermissions, module.view) && validSubModules.length === 0) return acc

    acc.push({ ...module, subModules: validSubModules })
    return acc
  }, [])
}
