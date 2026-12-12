import { gql } from '@apollo/client'

const CHALLENGE_FIELDS = gql`
  fragment RewardsChallengeFields on RewardsChallenge {
    id name draftRule draftXp revision publishedVersion
  }
`

const PROGRESS_FIELDS = gql`
  fragment RewardsProgressFields on RewardsChallengeProgress {
    challengeId periodStart challengeVersion evaluatedAt matched explanation xp
  }
`

const REDEMPTION_FIELDS = gql`
  fragment RewardsRedemptionFields on RewardsRedemption {
    id rewardId rewardName cost status createdAt resolvedAt
  }
`

export const REWARDS_OVERVIEW = gql`
  query RewardsOverview {
    rewardsChallenges { ...RewardsChallengeFields }
    rewardsXpBalance
    rewardsXpHistory { id challengeId challengeVersion periodStart delta createdAt }
  }
  ${CHALLENGE_FIELDS}
`
export const REWARDS_PROGRESS = gql`
  query RewardsProgress($id: ID!, $month: String!) {
    rewardsChallengeProgress(id: $id, month: $month) { ...RewardsProgressFields }
  }
  ${PROGRESS_FIELDS}
`
export const REWARDS_WALLET = gql`
  query RewardsWallet {
    rewardsCoinBalance
    rewardsCoinHistory { id type sourceId delta createdAt }
    rewardsRedemptionCatalog { id name cost active fulfillment providerSku }
    rewardsRedemptions { ...RewardsRedemptionFields }
  }
  ${REDEMPTION_FIELDS}
`
export const REWARDS_WALLET_ACCESS = gql`
  query RewardsWalletAccess {
    rewardsWalletAccess { actorId available canOperate isPlatformOperator canRedeem }
  }
`
export const REWARDS_MERCHANT_LEVEL = gql`
  query RewardsMerchantLevel {
    rewardsMerchantLevel {
      version publishedAt xp remainingXp
      levels { name minXp color icon }
      current { name minXp color icon }
      next { name minXp color icon }
    }
  }
`
export const REWARDS_PUBLISH_LEVELS = gql`
  mutation PublishRewardsLevels($levels: [RewardsLevelInput!]!, $expectedVersion: Int!, $idempotencyKey: String!) {
    publishRewardsLevels(levels: $levels, expectedVersion: $expectedVersion, idempotencyKey: $idempotencyKey)
  }
`
export const REWARDS_GRANTS = gql`
  query RewardsGrants {
    rewardsCoinGrants { sourceId amount reason requestedBy requestedAt approvedBy approvedAt }
  }
`
export const REWARDS_VERSIONS = gql`
  query RewardsChallengeVersions($id: ID!) {
    rewardsChallengeVersions(id: $id) { id version name xp publishedAt }
  }
`
export const REWARDS_SIMULATE = gql`
  query SimulateRewardsSalesRule($ruleJson: String!, $startAt: DateTime!, $endAt: DateTime!) {
    simulateRewardsSalesRule(ruleJson: $ruleJson, startAt: $startAt, endAt: $endAt) { matched explanation }
  }
`
export const REWARDS_UPDATE = gql`
  mutation UpdateRewardsChallenge($id: ID!, $expectedRevision: Int!, $name: String!, $ruleJson: String!, $xp: Int) {
    updateRewardsChallenge(id: $id, expectedRevision: $expectedRevision, name: $name, ruleJson: $ruleJson, xp: $xp) {
      ...RewardsChallengeFields
    }
  }
  ${CHALLENGE_FIELDS}
`
export const REWARDS_CREATE = gql`
  mutation CreateRewardsChallenge($name: String!, $ruleJson: String!, $idempotencyKey: String!, $xp: Int) {
    createRewardsChallenge(name: $name, ruleJson: $ruleJson, idempotencyKey: $idempotencyKey, xp: $xp) {
      ...RewardsChallengeFields
    }
  }
  ${CHALLENGE_FIELDS}
`
export const REWARDS_PUBLISH = gql`
  mutation PublishRewardsChallenge($id: ID!, $expectedRevision: Int!, $idempotencyKey: String!) {
    publishRewardsChallenge(id: $id, expectedRevision: $expectedRevision, idempotencyKey: $idempotencyKey) {
      id challengeId version
    }
  }
`
export const REWARDS_RECONCILE = gql`
  mutation ReconcileRewardsChallenge($id: ID!, $month: String!) {
    reconcileRewardsChallenge(id: $id, month: $month) { ...RewardsProgressFields }
  }
  ${PROGRESS_FIELDS}
`
export const REWARDS_REDEEM = gql`
  mutation RedeemRewardsCatalogItem($rewardId: ID!, $idempotencyKey: String!) {
    redeemRewardsCatalogItem(rewardId: $rewardId, idempotencyKey: $idempotencyKey) { ...RewardsRedemptionFields }
  }
  ${REDEMPTION_FIELDS}
`
export const REWARDS_REQUEST_GRANT = gql`
  mutation RequestRewardsCoinGrant($sourceId: String!, $amount: Int!, $reason: String!) {
    requestRewardsCoinGrant(sourceId: $sourceId, amount: $amount, reason: $reason) { sourceId requestedAt }
  }
`
export const REWARDS_APPROVE_GRANT = gql`
  mutation ApproveRewardsCoinGrant($sourceId: String!) {
    approveRewardsCoinGrant(sourceId: $sourceId) { sourceId approvedAt }
  }
`
export const REWARDS_CREATE_CATALOG = gql`
  mutation CreateRewardsCatalogItem($name: String!, $cost: Int!, $idempotencyKey: String!) {
    createRewardsCatalogItem(name: $name, cost: $cost, idempotencyKey: $idempotencyKey) { id }
  }
`
export const REWARDS_DEACTIVATE_CATALOG = gql`
  mutation DeactivateRewardsCatalogItem($id: ID!) {
    deactivateRewardsCatalogItem(id: $id)
  }
`
export const REWARDS_RESOLVE = gql`
  mutation ResolveRewardsRedemption($id: ID!, $outcome: RewardsRedemptionOutcome!, $reference: String!) {
    resolveRewardsRedemption(id: $id, outcome: $outcome, reference: $reference) { id status }
  }
`
