import { createContext, createElement, useContext, useMemo, type Context, type ReactNode } from 'react'

import {
  createDateFormatter,
  DEFAULT_DATE_FORMAT_SETTINGS,
  type DateFormatSettings,
  type DateFormatter
} from '../../utils/dateFormat'
import { ConfigurationScope } from '../useAppConfigurations/types/configuration.types'
import { useGetConfigurations } from '../useAppConfigurations/useGetConfigurations'

/**
 * The context lives on `globalThis` under a registered symbol so other packages
 * (pkg-components) read the very same context without depending on this one.
 */
const CONTEXT_KEY = Symbol.for('app.dateFormat.context')
/** Same idea for plain functions: pkg-components reads the current formatter from here. */
const CURRENT_KEY = Symbol.for('app.dateFormat.current')

type GlobalWithContext = typeof globalThis & { [CONTEXT_KEY]?: Context<DateFormatter>, [CURRENT_KEY]?: DateFormatter }

const getDateFormatContext = (): Context<DateFormatter> => {
  const g = globalThis as GlobalWithContext
  if (!g[CONTEXT_KEY]) {
    g[CONTEXT_KEY] = createContext<DateFormatter>(createDateFormatter(DEFAULT_DATE_FORMAT_SETTINGS))
  }
  return g[CONTEXT_KEY] as Context<DateFormatter>
}

export const DateFormatContext = getDateFormatContext()

let currentFormatter: DateFormatter = createDateFormatter(DEFAULT_DATE_FORMAT_SETTINGS)

/**
 * Formatter for plain functions (helpers, utils, table mappers) that cannot use
 * hooks. It always reflects the settings of the mounted DateFormatProvider.
 * Inside components prefer `useDateFormat()`, which also re-renders on change.
 * @returns The current formatter.
 */
export const getDateFormatter = (): DateFormatter => currentFormatter

/**
 * Return type kept neutral on purpose: consumers may compile against a
 * different @types/react major (18 here, 19 in the admin), whose element types
 * are not mutually assignable.
 */
 
type ProviderComponent<P> = (props: P) => any

interface DateFormatProviderProps {
  settings?: Partial<DateFormatSettings>
  children?: ReactNode
}

/**
 * Provides formatters bound to explicit settings.
 * @param root0 - Formatting options.
 * @param root0.settings - Explicit regional settings.
 * @param root0.children - Subtree that reads the formatters.
 * @returns Context provider element.
 */
export const DateFormatProvider: ProviderComponent<DateFormatProviderProps> = ({ settings, children }) => {
  const { dateFormat, timezone, locale, hour12 } = settings ?? {}
  const value = useMemo(() => {
    const formatter = createDateFormatter({ dateFormat, timezone, locale, hour12 })
    currentFormatter = formatter
    ;(globalThis as GlobalWithContext)[CURRENT_KEY] = formatter
    return formatter
  }, [dateFormat, timezone, locale, hour12])
  return createElement(DateFormatContext.Provider, { value }, children)
}

/** componentName/keys where the owner saves the regional settings. */
export const STORE_SETTINGS_COMPONENT_NAME = 'StoreSettings'

interface StoredConfiguration { key: string, value: unknown }

/**
 * Reads the store regional settings (dateFormat, timezone, numberFormat) and
 * exposes them through DateFormatContext. Every member can read STORE scope.
 * @param root0 - Formatting options.
 * @param root0.children - Subtree that reads the formatters.
 * @param root0.skip - Skip the configuration query (e.g. no active store).
 * @returns Context provider element.
 */
export const StoreDateFormatProvider: ProviderComponent<{ children?: ReactNode, skip?: boolean }> = ({ children, skip = false }) => {
  const { configurations } = useGetConfigurations({
    scope: ConfigurationScope.STORE,
    componentName: STORE_SETTINGS_COMPONENT_NAME,
    skip
  })
  const settings = useMemo(() => {
    if (skip) return {}
    const stored: Record<string, unknown> = {}
    for (const item of configurations as StoredConfiguration[]) stored[item.key] = item.value
    return {
      dateFormat: stored.dateFormat,
      timezone: stored.timezone,
      locale: typeof stored.numberFormat === 'string' ? stored.numberFormat : undefined
    } as Partial<DateFormatSettings>
  }, [configurations, skip])
  return createElement(DateFormatProvider, { settings }, children)
}

/**
 * Formatters bound to the store regional settings.
 * @returns Formatter bound to the store settings.
 */
export const useDateFormat = (): DateFormatter => useContext(DateFormatContext)
