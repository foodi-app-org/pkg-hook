'use client'

import { gql, useMutation, useQuery, type QueryResult } from '@apollo/client'

export type RewardsBudgetPeriod = 'TOTAL' | 'MONTHLY'
export type RewardsCampaignTrigger = 'ACHIEVEMENT_EARNED' | 'LEVEL_REACHED' | 'CHALLENGE_MATCHED'
export interface RewardsBudget {
  id: string; name: string; capCoins: number; period: RewardsBudgetPeriod; status: string; periodKey: string
  usedCoins: number; reservedCoins: number; createdBy: string; createdAt: string; closedAt: string | null
}
export interface RewardsCampaign {
  id: string; name: string; triggerKind: RewardsCampaignTrigger; triggerRef: string; coins: number; budgetId: string
  startsAt: string; endsAt: string | null; status: 'DRAFT' | 'ACTIVE' | 'PAUSED' | 'ENDED'
  createdBy: string; createdAt: string; activatedBy: string | null; activatedAt: string | null; endedAt: string | null
}
export interface RewardsCampaignGrant {
  campaignId: string; factKey: string; status: string; coins: number; reversedCoins: number; outstandingCoins: number
  createdAt: string; reversedAt: string | null; reason: string | null
}
export interface RewardsDelivery {
  redemptionId: string; provider: string; sku: string; status: string; attempts: number; nextAttemptAt: string
  providerReference: string | null; lastError: string | null; createdAt: string; deliveredAt: string | null; reconciledAt: string | null
}
export interface RewardsCampaignOperations {
  budgets: RewardsBudget[]; campaigns: RewardsCampaign[]; grants: RewardsCampaignGrant[]; deliveries: RewardsDelivery[]; deliveryProvider: string | null
}
export interface RewardsCampaignInput {
  name: string; triggerKind: RewardsCampaignTrigger; triggerRef: string; coins: number; budgetId: string; startsAt: string; endsAt: string | null
}

const CAMPAIGN = gql`fragment RewardsCampaignFields on RewardsCampaign {
  id name triggerKind triggerRef coins budgetId startsAt endsAt status createdBy createdAt activatedBy activatedAt endedAt
}`
const BUDGET = gql`fragment RewardsBudgetFields on RewardsBudget { id name capCoins period status periodKey usedCoins reservedCoins createdBy createdAt closedAt }`
export const REWARDS_CAMPAIGN_OPERATIONS = gql`
  query RewardsCampaignOperations {
    rewardsCampaignOperations {
      deliveryProvider
      budgets { ...RewardsBudgetFields }
      campaigns { ...RewardsCampaignFields }
      grants { campaignId factKey status coins reversedCoins outstandingCoins createdAt reversedAt reason }
      deliveries { redemptionId provider sku status attempts nextAttemptAt providerReference lastError createdAt deliveredAt reconciledAt }
    }
  }
  ${BUDGET}
  ${CAMPAIGN}
`
const CREATE_BUDGET = gql`mutation CreateRewardsBudget($idempotencyKey: String!, $name: String!, $capCoins: Int!, $period: RewardsBudgetPeriod!) {
  createRewardsBudget(idempotencyKey: $idempotencyKey, name: $name, capCoins: $capCoins, period: $period) { ...RewardsBudgetFields }
} ${BUDGET}`
const CLOSE_BUDGET = gql`mutation CloseRewardsBudget($id: ID!) { closeRewardsBudget(id: $id) }`
const CREATE_CAMPAIGN = gql`mutation CreateRewardsCampaign($idempotencyKey: String!, $input: RewardsCampaignInput!) {
  createRewardsCampaign(idempotencyKey: $idempotencyKey, input: $input) { ...RewardsCampaignFields }
} ${CAMPAIGN}`
const ACTIVATE = gql`mutation ActivateRewardsCampaign($id: ID!) { activateRewardsCampaign(id: $id) { ...RewardsCampaignFields } } ${CAMPAIGN}`
const PAUSE = gql`mutation PauseRewardsCampaign($id: ID!) { pauseRewardsCampaign(id: $id) { ...RewardsCampaignFields } } ${CAMPAIGN}`
const END = gql`mutation EndRewardsCampaign($id: ID!) { endRewardsCampaign(id: $id) { ...RewardsCampaignFields } } ${CAMPAIGN}`
const CREATE_EXTERNAL_ITEM = gql`mutation CreateRewardsExternalCatalogItem($idempotencyKey: String!, $name: String!, $cost: Int!, $providerSku: String!) {
  createRewardsExternalCatalogItem(idempotencyKey: $idempotencyKey, name: $name, cost: $cost, providerSku: $providerSku) { id }
}`
const RETRY_DELIVERY = gql`mutation RetryRewardsDelivery($redemptionId: ID!) { retryRewardsDelivery(redemptionId: $redemptionId) }`

const options = (storeId: string) => ({ fetchPolicy: 'no-cache' as const, errorPolicy: 'none' as const, context: { queryDeduplication: false, rewardsScope: storeId } })

/**
 * Budgets, campaigns and deliveries of the central authority (platform operators).
 * @param storeId active store; scopes every request
 * @param enabled skip the request when false
 * @returns Apollo query result with rewardsCampaignOperations
 */
export function useRewardsCampaignOperations(storeId: string, enabled: boolean): QueryResult<{ rewardsCampaignOperations: RewardsCampaignOperations }> {
  return useQuery<{ rewardsCampaignOperations: RewardsCampaignOperations }>(REWARDS_CAMPAIGN_OPERATIONS, { ...options(storeId), notifyOnNetworkStatusChange: true, skip: !enabled || !storeId })
}

/**
 * Campaign and budget mutations. Each call checks the server answer before resolving.
 * @param storeId active store; scopes every request
 * @returns async actions
 */
export function useRewardsCampaignActions(storeId: string) {
  const o = options(storeId)
  const [createBudget] = useMutation<{ createRewardsBudget: RewardsBudget }>(CREATE_BUDGET, o)
  const [closeBudget] = useMutation<{ closeRewardsBudget: boolean }>(CLOSE_BUDGET, o)
  const [createCampaign] = useMutation<{ createRewardsCampaign: RewardsCampaign }>(CREATE_CAMPAIGN, o)
  const [activate] = useMutation<{ activateRewardsCampaign: RewardsCampaign }>(ACTIVATE, o)
  const [pause] = useMutation<{ pauseRewardsCampaign: RewardsCampaign }>(PAUSE, o)
  const [end] = useMutation<{ endRewardsCampaign: RewardsCampaign }>(END, o)
  const [createExternal] = useMutation<{ createRewardsExternalCatalogItem: { id: string } }>(CREATE_EXTERNAL_ITEM, o)
  const [retry] = useMutation<{ retryRewardsDelivery: boolean }>(RETRY_DELIVERY, o)
  const ensure = <T>(value: T | null | undefined): T => { if (value === null || value === undefined) throw new Error('REWARDS_RESULT_UNKNOWN'); return value }
  return {
    async createBudget(input: { idempotencyKey: string; name: string; capCoins: number; period: RewardsBudgetPeriod }): Promise<RewardsBudget> {
      return ensure((await createBudget({ variables: input })).data?.createRewardsBudget)
    },
    async closeBudget(id: string): Promise<void> {
      if ((await closeBudget({ variables: { id } })).data?.closeRewardsBudget !== true) throw new Error('REWARDS_RESULT_UNKNOWN')
    },
    async createCampaign(idempotencyKey: string, input: RewardsCampaignInput): Promise<RewardsCampaign> {
      return ensure((await createCampaign({ variables: { idempotencyKey, input } })).data?.createRewardsCampaign)
    },
    async activate(id: string): Promise<RewardsCampaign> { return ensure((await activate({ variables: { id } })).data?.activateRewardsCampaign) },
    async pause(id: string): Promise<RewardsCampaign> { return ensure((await pause({ variables: { id } })).data?.pauseRewardsCampaign) },
    async end(id: string): Promise<RewardsCampaign> { return ensure((await end({ variables: { id } })).data?.endRewardsCampaign) },
    async createExternalItem(input: { idempotencyKey: string; name: string; cost: number; providerSku: string }): Promise<string> {
      return ensure((await createExternal({ variables: input })).data?.createRewardsExternalCatalogItem?.id)
    },
    async retryDelivery(redemptionId: string): Promise<void> {
      if ((await retry({ variables: { redemptionId } })).data?.retryRewardsDelivery !== true) throw new Error('REWARDS_RESULT_UNKNOWN')
    }
  }
}
