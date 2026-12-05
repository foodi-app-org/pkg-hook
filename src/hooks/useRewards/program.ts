'use client'

import { gql, useApolloClient, useMutation, useQuery, type QueryResult } from '@apollo/client'
import { useEffect } from 'react'

export type RewardsLevelState = 'REACHED' | 'CURRENT' | 'LOCKED'
export type RewardsAchievementState = 'LOCKED' | 'AVAILABLE' | 'IN_PROGRESS' | 'PENDING_VALIDATION' | 'EARNED' | 'REVOKED' | 'EXPIRED' | 'DRAFT'
/**
 * Commercial availability of a feature. PROVISIONAL and GRACE_PERIOD are usable; RESTRICTED pauses
 * expansion operations (data is kept) until the next effective sale. The backend enforces it.
 */
export type RewardsFeatureState = 'UNLOCKED' | 'LOCKED' | 'NOT_GATED' | 'REVOKED' | 'EXPIRED' | 'PROVISIONAL' | 'GRACE_PERIOD' | 'RESTRICTED'
export const USABLE_REWARDS_FEATURE_STATES: readonly RewardsFeatureState[] = ['UNLOCKED', 'NOT_GATED', 'PROVISIONAL', 'GRACE_PERIOD']
export type RewardsSyncStatus = 'NOT_LINKED' | 'PENDING' | 'SYNCED' | 'ERROR' | 'CENTRAL'

export interface RewardsProgramLevel {
  code: string; name: string; description: string; minXp: string; color: string; icon: string; rarity: string
  requires: string[]; requiresNames: string[]; unlocks: string[]; state: RewardsLevelState
}
export interface RewardsAchievement {
  code: string; name: string; description: string; category: string; icon: string; color: string; shape: string; rarity: string
  xp: number; frequency: string; validation: string; state: RewardsAchievementState; draftReason: string | null
  metric: string | null; unit: string | null; progress: string | null; target: string | null
  earnedAt: string | null; confirmation: string | null; unlocks: string[]
  /** false: medal kept as history after its facts changed (refund); null when not earned. */
  backed: boolean | null
  requiresFeature: string | null
}
export interface RewardsFeature {
  key: string; name: string; description: string; icon: string; state: RewardsFeatureState
  lockedTitle: string; lockedDescription: string; actionLabel: string; actionHref: string
  unlockedBy: string; unlockedByName: string; duration: string; revocation: string
  source: string | null; confirmation: string | null; grantedAt: string | null
  vestedAt: string | null; graceEndsAt: string | null
}
export interface RewardsLevelTransition {
  seq: number; fromLevel: string | null; toLevel: string; fromXp: string; toXp: string
  direction: string; reason: string; programVersion: number; occurredAt: string
}
export interface RewardsNotification { id: string; kind: string; payload: string; createdAt: string }
export interface RewardsProfile {
  storeId: string; programName: string; programVersion: number
  /** XP supporting the current level; historicalXp never decreases, pausedXp counts again with the next sale. */
  xp: string; historicalXp: string; pausedXp: string
  level: RewardsProgramLevel; next: RewardsProgramLevel | null; highest: RewardsProgramLevel
  remainingXp: string | null; progressBasisPoints: number; missingRequirements: string[]; streak: number
  levels: RewardsProgramLevel[]; achievements: RewardsAchievement[]; features: RewardsFeature[]
  history: RewardsLevelTransition[]; notifications: RewardsNotification[]; metricsAt: string | null
  confirmedLevel: RewardsProgramLevel | null; confirmedXp: string | null; confirmedAt: string | null
  sync: { status: RewardsSyncStatus; pending: number; quarantined: number; capturedThrough: string | null }
}
export interface RewardsFeatureAccess { storeId: string; features: RewardsFeature[]; notifications: RewardsNotification[] }
export interface RewardsMetricOption { key: string; unit: 'count' | 'COP_minor'; label: string }
export interface RewardsProgramDraft { version: number; source: string; publishedAt: string; definitionJson: string; metrics: string[]; metricCatalog: RewardsMetricOption[] }
export interface RewardsProgramPreview { currentLevel: string; projectedLevel: string; xp: string; newAchievements: string[]; removedAchievements: string[] }

const LEVEL = gql`fragment RewardsProgramLevelFields on RewardsProgramLevel { code name description minXp color icon rarity requires requiresNames unlocks state }`
const FEATURE = gql`fragment RewardsFeatureFields on RewardsFeature {
  key name description icon state lockedTitle lockedDescription actionLabel actionHref unlockedBy unlockedByName duration revocation source confirmation grantedAt vestedAt graceEndsAt
}`
const PROFILE = gql`
  fragment RewardsProfileFields on RewardsProfile {
    storeId programName programVersion xp historicalXp pausedXp remainingXp progressBasisPoints missingRequirements streak metricsAt confirmedXp confirmedAt
    confirmedLevel { ...RewardsProgramLevelFields }
    level { ...RewardsProgramLevelFields } next { ...RewardsProgramLevelFields } highest { ...RewardsProgramLevelFields }
    levels { ...RewardsProgramLevelFields }
    achievements { code name description category icon color shape rarity xp frequency validation state draftReason metric unit progress target earnedAt confirmation unlocks backed requiresFeature }
    features { ...RewardsFeatureFields }
    history { seq fromLevel toLevel fromXp toXp direction reason programVersion occurredAt }
    notifications { id kind payload createdAt }
    sync { status pending quarantined capturedThrough }
  }
  ${LEVEL}
  ${FEATURE}
`
export const REWARDS_PROFILE = gql`query RewardsProfile { rewardsProfile { ...RewardsProfileFields } } ${PROFILE}`
export const REWARDS_REFRESH_PROFILE = gql`mutation RefreshRewardsProgress { refreshRewardsProgress { ...RewardsProfileFields } } ${PROFILE}`
export const REWARDS_FEATURE_ACCESS = gql`
  query RewardsFeatureAccess { rewardsFeatureAccess { storeId features { ...RewardsFeatureFields } notifications { id kind payload createdAt } } }
  ${FEATURE}
`
export const REWARDS_ACK_NOTIFICATION = gql`mutation AcknowledgeRewardsNotification($id: ID!) { acknowledgeRewardsNotification(id: $id) }`
export const REWARDS_PROGRAM_DRAFT = gql`query RewardsProgramDraft { rewardsProgramDraft { version source publishedAt definitionJson metrics metricCatalog { key unit label } } }`
export const REWARDS_PROGRAM_PREVIEW = gql`
  query PreviewRewardsProgram($definitionJson: String!) {
    previewRewardsProgram(definitionJson: $definitionJson) { currentLevel projectedLevel xp newAchievements removedAchievements }
  }
`
export const REWARDS_PUBLISH_PROGRAM = gql`
  mutation PublishRewardsProgram($definitionJson: String!, $expectedVersion: Int!, $idempotencyKey: String!) {
    publishRewardsProgram(definitionJson: $definitionJson, expectedVersion: $expectedVersion, idempotencyKey: $idempotencyKey)
  }
`

// Results are never cached across stores: every request carries the active store scope
// and uses no-cache, so switching store cannot show another merchant's progress or rights.
const scope = (storeId: string) => ({ queryDeduplication: false, rewardsScope: storeId })
const read = (storeId: string) => ({ fetchPolicy: 'no-cache' as const, errorPolicy: 'none' as const, context: scope(storeId), notifyOnNetworkStatusChange: true })
const write = (storeId: string) => ({ fetchPolicy: 'no-cache' as const, errorPolicy: 'none' as const, context: scope(storeId) })

/**
 * Merchant progression profile (level, XP, medals, features, history) of the active store.
 * @param storeId active store; scopes the request
 * @param enabled skip the request when false
 * @returns Apollo query result with rewardsProfile
 */
export function useMerchantRewardsProfile(storeId: string, enabled = true): QueryResult<{ rewardsProfile: RewardsProfile }> {
  return useQuery<{ rewardsProfile: RewardsProfile }>(REWARDS_PROFILE, { ...read(storeId), skip: !enabled || !storeId })
}

export interface RewardsLevelSummary {
  storeId: string; xp: string; pausedXp: string; remainingXp: string; progressBasisPoints: number
  level: Pick<RewardsProgramLevel, 'code' | 'name' | 'color' | 'icon'>
  next: Pick<RewardsProgramLevel, 'code' | 'name'> | null
  features: Array<Pick<RewardsFeature, 'key' | 'state' | 'graceEndsAt'>>
}
export const REWARDS_LEVEL_SUMMARY = gql`query RewardsLevelSummary { rewardsProfile {
  storeId xp pausedXp remainingXp progressBasisPoints level { code name color icon } next { code name } features { key state graceEndsAt }
} }`

/**
 * Light profile for the header level indicator. Refreshes periodically and when the window regains focus.
 * @param storeId active store; scopes the request
 * @param enabled skip the request when false (e.g. without settings.read)
 * @param pollInterval refresh interval in ms
 * @returns Apollo query result with the level summary
 */
export function useRewardsLevelSummary(storeId: string, enabled = true, pollInterval = 30_000): QueryResult<{ rewardsProfile: RewardsLevelSummary }> {
  const query = useQuery<{ rewardsProfile: RewardsLevelSummary }>(REWARDS_LEVEL_SUMMARY, { ...read(storeId), notifyOnNetworkStatusChange: false, skip: !enabled || !storeId, pollInterval })
  const { refetch } = query
  useEffect(() => {
    if (!enabled || !storeId || typeof window === 'undefined') return undefined
    const onFocus = (): void => { void refetch().catch(() => undefined) }
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [enabled, storeId, refetch])
  return query
}

/**
 * Commercial availability of gated features (WhatsApp, invitations).
 * @param storeId active store; scopes the request
 * @param enabled skip the request when false
 * @param pollInterval optional refresh interval in ms
 * @returns Apollo query result with rewardsFeatureAccess
 */
export function useRewardFeatureAccess(storeId: string, enabled = true, pollInterval = 0): QueryResult<{ rewardsFeatureAccess: RewardsFeatureAccess }> {
  return useQuery<{ rewardsFeatureAccess: RewardsFeatureAccess }>(REWARDS_FEATURE_ACCESS, { ...read(storeId), skip: !enabled || !storeId, pollInterval })
}

/**
 * Latest official program definition, for platform operators.
 * @param storeId active store; scopes the request
 * @param enabled skip the request when false
 * @returns Apollo query result with rewardsProgramDraft
 */
export function useRewardsProgramDraft(storeId: string, enabled: boolean): QueryResult<{ rewardsProgramDraft: RewardsProgramDraft }> {
  return useQuery<{ rewardsProgramDraft: RewardsProgramDraft }>(REWARDS_PROGRAM_DRAFT, { ...read(storeId), skip: !enabled || !storeId })
}

/**
 * Program mutations: acknowledge notifications, refresh progress, preview and publish versions.
 * @param storeId active store; scopes every request
 * @returns async actions that validate the server answer
 */
export function useRewardsProgramActions(storeId: string) {
  const client = useApolloClient()
  const options = write(storeId)
  const [ack] = useMutation<{ acknowledgeRewardsNotification: boolean }, { id: string }>(REWARDS_ACK_NOTIFICATION, options)
  const [refresh] = useMutation<{ refreshRewardsProgress: RewardsProfile }>(REWARDS_REFRESH_PROFILE, options)
  const [publish] = useMutation<{ publishRewardsProgram: number }, { definitionJson: string; expectedVersion: number; idempotencyKey: string }>(REWARDS_PUBLISH_PROGRAM, options)

  return {
    async acknowledge(id: string): Promise<void> {
      const { data } = await ack({ variables: { id } })
      if (data?.acknowledgeRewardsNotification !== true) throw new Error('REWARDS_RESULT_UNKNOWN')
    },
    async refresh(): Promise<RewardsProfile> {
      const { data } = await refresh()
      if (data?.refreshRewardsProgress?.storeId !== storeId) throw new Error('REWARDS_RESULT_UNKNOWN')
      return data.refreshRewardsProgress
    },
    async preview(definitionJson: string): Promise<RewardsProgramPreview> {
      const { data } = await client.query<{ previewRewardsProgram: RewardsProgramPreview }>({ query: REWARDS_PROGRAM_PREVIEW, variables: { definitionJson }, ...options })
      if (!data?.previewRewardsProgram) throw new Error('REWARDS_RESULT_UNKNOWN')
      return data.previewRewardsProgram
    },
    async publish(input: { definitionJson: string; expectedVersion: number; idempotencyKey: string }): Promise<number> {
      const { data } = await publish({ variables: input })
      if (data?.publishRewardsProgram !== input.expectedVersion + 1) throw new Error('REWARDS_RESULT_UNKNOWN')
      return data.publishRewardsProgram
    }
  }
}

/**
 * FEATURE_LOCKED details from a GraphQL error, so screens can render the locked state instead of a generic error.
 * @param error Apollo error
 * @returns lock details or null when the error is not FEATURE_LOCKED
 */
export function featureLockedDetails(error: unknown): { feature: string; state: string; title: string; requirement: string; actionHref: string } | null {
  const errors = (error as { graphQLErrors?: Array<{ extensions?: Record<string, unknown> }> } | null)?.graphQLErrors ?? []
  const ext = errors.find(e => e.extensions?.code === 'FEATURE_LOCKED')?.extensions
  if (!ext) return null
  return { feature: String(ext.feature ?? ''), state: String(ext.state ?? 'LOCKED'), title: String(ext.title ?? ''), requirement: String(ext.requirement ?? ''), actionHref: String(ext.actionHref ?? '/') }
}
