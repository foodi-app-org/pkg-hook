'use client'

import { useApolloClient, useMutation, useQuery, type QueryResult } from '@apollo/client'

import {
  REWARDS_APPROVE_GRANT,
  REWARDS_CREATE,
  REWARDS_CREATE_CATALOG,
  REWARDS_DEACTIVATE_CATALOG,
  REWARDS_GRANTS,
  REWARDS_MERCHANT_LEVEL,
  REWARDS_OVERVIEW,
  REWARDS_PROGRESS,
  REWARDS_PUBLISH,
  REWARDS_PUBLISH_LEVELS,
  REWARDS_RECONCILE,
  REWARDS_REDEEM,
  REWARDS_REQUEST_GRANT,
  REWARDS_RESOLVE,
  REWARDS_SIMULATE,
  REWARDS_UPDATE,
  REWARDS_VERSIONS,
  REWARDS_WALLET,
  REWARDS_WALLET_ACCESS
} from './queries'

export interface RewardsChallengeSummary {
  id: string
  name: string
  draftRule: string
  draftXp: number
  revision: number
  publishedVersion: number
}

export interface RewardsProgressSnapshot {
  challengeId: string
  periodStart: string
  challengeVersion: number
  evaluatedAt: string
  matched: boolean
  explanation: string
  xp: number
}

export interface RewardsXpMovement {
  id: string
  challengeId: string
  challengeVersion: number
  periodStart: string
  delta: number
  createdAt: string
}

export interface RewardsCatalogEntry {
  id: string
  name: string
  cost: number
  active: boolean
  fulfillment?: 'MANUAL' | 'EXTERNAL'
  providerSku?: string | null
}

export interface RewardsRedemptionSummary {
  id: string
  rewardId: string
  rewardName: string
  cost: number
  status: 'PENDING' | 'FULFILLED' | 'CANCELLED'
  createdAt: string
  resolvedAt: string | null
}

interface RewardsOverviewData {
  rewardsChallenges: RewardsChallengeSummary[]
  rewardsXpBalance: string
  rewardsXpHistory: RewardsXpMovement[]
}

interface RewardsWalletData {
  rewardsCoinBalance: number
  rewardsCoinHistory: { id: string; type: string; sourceId: string; delta: number; createdAt: string }[]
  rewardsRedemptionCatalog: RewardsCatalogEntry[]
  rewardsRedemptions: RewardsRedemptionSummary[]
}
export interface RewardsWalletAccess {
  actorId: string
  available: boolean
  canOperate: boolean
  /** May author XP challenges (same rule as the backend); independent of the central authority. */
  isPlatformOperator: boolean
  canRedeem: boolean
}
export interface RewardsCoinGrant {
  sourceId: string
  amount: number
  reason: string
  requestedBy: string
  requestedAt: string
  approvedBy: string | null
  approvedAt: string | null
}
export interface RewardsVersionSummary {
  id: string
  version: number
  name: string
  xp: number
  publishedAt: string
}
export interface RewardsLevel {
  name: string
  minXp: string
  color: string
  icon: 'badge' | 'star' | 'goal' | 'promo'
}
export interface RewardsMerchantLevel {
  version: number
  publishedAt: string | null
  xp: string
  remainingXp: string | null
  current: RewardsLevel | null
  next: RewardsLevel | null
  levels: RewardsLevel[]
}

interface RewardsPeriodInput { id: string; month: string }
interface RewardsCreateInput { name: string; ruleJson: string; idempotencyKey: string; xp: number }
interface RewardsPublishInput { id: string; expectedRevision: number; idempotencyKey: string }
interface RewardsRedeemInput { rewardId: string; idempotencyKey: string }
interface RewardsUpdateInput { id: string; expectedRevision: number; name: string; ruleJson: string; xp: number }
interface RewardsGrantInput { sourceId: string; amount: number; reason: string }
interface RewardsResolveInput { id: string; outcome: 'FULFILLED' | 'CANCELLED'; reference: string }
export interface RewardsSimulation {
  matched: boolean | null
  explanation: string
}

// The GraphQL authorization still comes from the session. The optional scope lets
// the POS transport reject a stale request when the active store has changed.
const requestContext = (storeId?: string) => ({ queryDeduplication: false, rewardsScope: storeId })
const readOptions = (storeId?: string) => ({
  fetchPolicy: 'no-cache' as const,
  errorPolicy: 'none' as const,
  context: requestContext(storeId),
  notifyOnNetworkStatusChange: true
})
const writeOptions = (storeId?: string) => ({ fetchPolicy: 'no-cache' as const, errorPolicy: 'none' as const, context: requestContext(storeId) })

/**
 * Challenges, XP balance and XP history of the active store.
 * @param enabled see signature
 * @param storeId see signature
 * @returns Apollo query result
 */
export function useRewardsOverview(enabled: boolean, storeId?: string): QueryResult<RewardsOverviewData> {
  return useQuery<RewardsOverviewData>(REWARDS_OVERVIEW, { ...readOptions(storeId), skip: !enabled })
}

/**
 * Progress of a challenge for a closed month.
 * @param input see signature
 * @param enabled see signature
 * @param storeId see signature
 * @returns Apollo query result
 */
export function useRewardsProgress(input: RewardsPeriodInput, enabled: boolean, storeId?: string): QueryResult<{ rewardsChallengeProgress: RewardsProgressSnapshot | null }, RewardsPeriodInput> {
  return useQuery<{ rewardsChallengeProgress: RewardsProgressSnapshot | null }, RewardsPeriodInput>(REWARDS_PROGRESS, {
    ...readOptions(storeId),
    skip: !enabled || !input.id || !input.month,
    variables: input
  })
}

/**
 * Coin balance, history, catalog and redemptions (central authority).
 * @param enabled see signature
 * @param storeId see signature
 * @returns Apollo query result
 */
export function useRewardsWallet(enabled: boolean, storeId?: string): QueryResult<RewardsWalletData> {
  return useQuery<RewardsWalletData>(REWARDS_WALLET, { ...readOptions(storeId), skip: !enabled })
}

/**
 * Whether the central wallet is available and what the actor may do.
 * @param enabled see signature
 * @param storeId see signature
 * @returns Apollo query result
 */
export function useRewardsWalletAccess(enabled: boolean, storeId: string): QueryResult<{ rewardsWalletAccess: RewardsWalletAccess }> {
  return useQuery<{ rewardsWalletAccess: RewardsWalletAccess }>(REWARDS_WALLET_ACCESS, { ...readOptions(storeId), skip: !enabled })
}

/**
 * Legacy merchant level projection (kept for compatibility).
 * @param enabled see signature
 * @param storeId see signature
 * @returns Apollo query result
 */
export function useRewardsLevel(enabled: boolean, storeId: string): QueryResult<{ rewardsMerchantLevel: RewardsMerchantLevel }> {
  return useQuery<{ rewardsMerchantLevel: RewardsMerchantLevel }>(REWARDS_MERCHANT_LEVEL, { ...readOptions(storeId), skip: !enabled })
}

/**
 * Pending and approved coin grants (platform operators).
 * @param enabled see signature
 * @param storeId see signature
 * @returns Apollo query result
 */
export function useRewardsGrants(enabled: boolean, storeId: string): QueryResult<{ rewardsCoinGrants: RewardsCoinGrant[] }> {
  return useQuery<{ rewardsCoinGrants: RewardsCoinGrant[] }>(REWARDS_GRANTS, { ...readOptions(storeId), skip: !enabled })
}

/**
 * Published versions of a challenge.
 * @param id see signature
 * @param storeId see signature
 * @returns Apollo query result
 */
export function useRewardsVersions(id: string, storeId: string): QueryResult<{ rewardsChallengeVersions: RewardsVersionSummary[] }, { id: string }> {
  return useQuery<{ rewardsChallengeVersions: RewardsVersionSummary[] }, { id: string }>(REWARDS_VERSIONS, {
    ...readOptions(storeId), skip: !id, variables: { id }
  })
}

/**
 * Challenge and redemption mutations for the active store.
 * @param storeId see signature
 * @returns async actions that validate the server answer
 */
export function useRewardsActions(storeId?: string) {
  const client = useApolloClient()
  const options = writeOptions(storeId)
  const [create] = useMutation<{ createRewardsChallenge: RewardsChallengeSummary }, RewardsCreateInput>(REWARDS_CREATE, options)
  const [update] = useMutation<{ updateRewardsChallenge: RewardsChallengeSummary }, RewardsUpdateInput>(REWARDS_UPDATE, options)
  const [publish] = useMutation<{ publishRewardsChallenge: { id: string; challengeId: string; version: number } }, RewardsPublishInput>(REWARDS_PUBLISH, options)
  const [reconcile] = useMutation<{ reconcileRewardsChallenge: RewardsProgressSnapshot }, RewardsPeriodInput>(REWARDS_RECONCILE, options)
  const [redeem] = useMutation<{ redeemRewardsCatalogItem: RewardsRedemptionSummary }, RewardsRedeemInput>(REWARDS_REDEEM, options)

  return {
    async simulate(input: { ruleJson: string; startAt: string; endAt: string }): Promise<RewardsSimulation> {
      const { data } = await client.query<{ simulateRewardsSalesRule: RewardsSimulation }>({
        query: REWARDS_SIMULATE, variables: input, ...writeOptions(storeId)
      })
      if (!data?.simulateRewardsSalesRule) throw new Error('REWARDS_RESULT_UNKNOWN')
      return data.simulateRewardsSalesRule
    },
    async create(input: RewardsCreateInput): Promise<RewardsChallengeSummary> {
      const { data } = await create({ variables: input })
      if (!data?.createRewardsChallenge) throw new Error('REWARDS_RESULT_UNKNOWN')
      return data.createRewardsChallenge
    },
    async update(input: RewardsUpdateInput): Promise<RewardsChallengeSummary> {
      const { data } = await update({ variables: input })
      if (data?.updateRewardsChallenge?.id !== input.id) throw new Error('REWARDS_RESULT_UNKNOWN')
      return data.updateRewardsChallenge
    },
    async publish(input: RewardsPublishInput): Promise<number> {
      const { data } = await publish({ variables: input })
      if (data?.publishRewardsChallenge?.challengeId !== input.id) throw new Error('REWARDS_RESULT_UNKNOWN')
      return data.publishRewardsChallenge.version
    },
    async reconcile(input: RewardsPeriodInput): Promise<RewardsProgressSnapshot> {
      const { data } = await reconcile({ variables: input })
      const result = data?.reconcileRewardsChallenge
      if (result?.challengeId !== input.id || result.periodStart.slice(0, 7) !== input.month) throw new Error('REWARDS_RESULT_UNKNOWN')
      return result
    },
    async redeem(input: RewardsRedeemInput): Promise<RewardsRedemptionSummary> {
      const { data } = await redeem({ variables: input })
      if (data?.redeemRewardsCatalogItem?.rewardId !== input.rewardId) throw new Error('REWARDS_RESULT_UNKNOWN')
      return data.redeemRewardsCatalogItem
    }
  }
}

/**
 * Platform operator mutations: grants, catalog, redemptions and levels.
 * @param storeId see signature
 * @returns async actions that validate the server answer
 */
export function useRewardsOperatorActions(storeId: string) {
  const options = writeOptions(storeId)
  const [request] = useMutation<{ requestRewardsCoinGrant: { sourceId: string } }, RewardsGrantInput>(REWARDS_REQUEST_GRANT, options)
  const [approve] = useMutation<{ approveRewardsCoinGrant: { sourceId: string; approvedAt: string | null } }, { sourceId: string }>(REWARDS_APPROVE_GRANT, options)
  const [create] = useMutation<{ createRewardsCatalogItem: { id: string } }, { name: string; cost: number; idempotencyKey: string }>(REWARDS_CREATE_CATALOG, options)
  const [deactivate] = useMutation<{ deactivateRewardsCatalogItem: boolean }, { id: string }>(REWARDS_DEACTIVATE_CATALOG, options)
  const [resolve] = useMutation<{ resolveRewardsRedemption: { id: string; status: string } }, RewardsResolveInput>(REWARDS_RESOLVE, options)
  const [publishLevels] = useMutation<{ publishRewardsLevels: number }, { levels: RewardsLevel[]; expectedVersion: number; idempotencyKey: string }>(REWARDS_PUBLISH_LEVELS, options)

  return {
    async publishLevels(input: { levels: RewardsLevel[]; expectedVersion: number; idempotencyKey: string }): Promise<number> {
      const { data } = await publishLevels({ variables: input })
      if (data?.publishRewardsLevels !== input.expectedVersion + 1) throw new Error('REWARDS_RESULT_UNKNOWN')
      return data.publishRewardsLevels
    },
    async request(input: RewardsGrantInput): Promise<void> {
      const { data } = await request({ variables: input })
      if (data?.requestRewardsCoinGrant?.sourceId !== input.sourceId) throw new Error('REWARDS_RESULT_UNKNOWN')
    },
    async approve(sourceId: string): Promise<void> {
      const { data } = await approve({ variables: { sourceId } })
      if (data?.approveRewardsCoinGrant?.sourceId !== sourceId || !data.approveRewardsCoinGrant.approvedAt) throw new Error('REWARDS_RESULT_UNKNOWN')
    },
    async createCatalog(input: { name: string; cost: number; idempotencyKey: string }): Promise<void> {
      const { data } = await create({ variables: input })
      if (!data?.createRewardsCatalogItem?.id) throw new Error('REWARDS_RESULT_UNKNOWN')
    },
    async deactivateCatalog(id: string): Promise<void> {
      const { data } = await deactivate({ variables: { id } })
      if (data?.deactivateRewardsCatalogItem !== true) throw new Error('REWARDS_RESULT_UNKNOWN')
    },
    async resolve(input: RewardsResolveInput): Promise<void> {
      const { data } = await resolve({ variables: input })
      if (data?.resolveRewardsRedemption?.id !== input.id || data.resolveRewardsRedemption.status !== input.outcome) throw new Error('REWARDS_RESULT_UNKNOWN')
    }
  }
}
export * from './program'
export * from './campaigns'
