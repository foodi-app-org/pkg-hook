export enum ConfigurationScope {
  APP = 'APP',
  STORE = 'STORE',
  USER = 'USER'
}

export enum ConfigurationEventType {
  CREATED = 'CREATED',
  UPDATED = 'UPDATED',
  DELETED = 'DELETED',
  RESET = 'RESET'
}

export interface ConfigurationIdentity {
  scope: ConfigurationScope
  componentName: string
  key: string
}

export interface UpsertConfigurationInput
  extends ConfigurationIdentity {
  value: unknown
  description?: string | null
}

export interface AppConfiguration {
  __typename?: 'AppConfiguration'
  id: string
  scope: ConfigurationScope
  componentName: string
  key: string
  value: unknown
  description: string | null
  version: number
  createdAt: string | null
  updatedAt: string | null
}

export interface ResolvedConfiguration {
  __typename?: string
  componentName: string
  key: string
  value: unknown
  sourceScope: ConfigurationScope
  version: number
  updatedAt: string | null
}

export interface ConfigurationResponse<T> {
  success: boolean
  message: string
  data: T | null
}

export type ConfigurationMutationResponse =
  ConfigurationResponse<AppConfiguration>

export type ConfigurationsMutationResponse =
  ConfigurationResponse<AppConfiguration[]>

export interface ConfigurationEvent {
  id: string
  configurationId?: string | null
  scope: ConfigurationScope
  componentName: string
  key: string
  eventType: ConfigurationEventType
  source?: string | null
  previousValue?: unknown
  newValue?: unknown
  actorId?: string | null
  correlationId?: string | null
  createdAt?: string
}
