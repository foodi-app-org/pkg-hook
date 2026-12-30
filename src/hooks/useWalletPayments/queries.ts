import { gql } from '@apollo/client'

const CHECKOUT = gql`
  fragment WalletCheckoutFields on WalletCheckout {
    id saleReference mode status saleTotalMinor walletTotalMinor receivedMinor outstandingMinor saleId problem environment createdAt
    attempt { id amountMinor status qrValue reference transactionId unconfirmed lastCode createdAt }
    attempts { id amountMinor status qrValue reference transactionId unconfirmed lastCode createdAt }
    receipts { id externalId amountMinor status confirmedAt verification confirmedBy }
  }
`
const SETUP = gql`fragment WalletSetupFields on WalletPaymentSetup { enabled environment vaultAvailable payId merchantCode clientHint verifiedAt version canConfirm
  manual { active payId qrValue qrName holderName businessName phone businessKey verifiedAt version }
  settings { allowPartial requireReference showOnDisplay voice confirmBy holdMinutes advancePosting }
}`

export const WALLET_PAYMENT_SETUP = gql`query WalletPaymentSetup { walletPaymentSetup { ...WalletSetupFields } } ${SETUP}`
export const WALLET_CHECKOUT = gql`query WalletCheckout($id: ID, $saleReference: String) { walletCheckout(id: $id, saleReference: $saleReference) { ...WalletCheckoutFields } } ${CHECKOUT}`
export const WALLET_PENDING = gql`query WalletPendingCheckouts($limit: Int) { walletPendingCheckouts(limit: $limit) { ...WalletCheckoutFields } } ${CHECKOUT}`
export const WALLET_INCIDENTS = gql`query WalletIncidents($limit: Int) { walletIncidents(limit: $limit) { id checkoutId attemptId kind detail at } }`

export const START_WALLET_CHECKOUT = gql`mutation StartWalletCheckout($sale: JSON!, $amount: String, $mode: WalletMode) { startWalletCheckout(sale: $sale, amount: $amount, mode: $mode) { ...WalletCheckoutFields } } ${CHECKOUT}`
export const NEXT_WALLET_QR = gql`mutation NextWalletQr($id: ID!, $amount: String) { nextWalletQr(id: $id, amount: $amount) { ...WalletCheckoutFields } } ${CHECKOUT}`
export const REFRESH_WALLET_CHECKOUT = gql`mutation RefreshWalletCheckout($id: ID!) { refreshWalletCheckout(id: $id) { ...WalletCheckoutFields } } ${CHECKOUT}`
export const RELEASE_WALLET_CHECKOUT = gql`mutation ReleaseWalletCheckout($id: ID!, $reason: String) { releaseWalletCheckout(id: $id, reason: $reason) { ...WalletCheckoutFields } } ${CHECKOUT}`
export const RETRY_WALLET_SETTLEMENT = gql`mutation RetryWalletSettlement($id: ID!, $cashSessionId: ID!) { retryWalletSettlement(id: $id, cashSessionId: $cashSessionId) { ...WalletCheckoutFields } } ${CHECKOUT}`
export const REQUEST_WALLET_REVERSAL = gql`mutation RequestWalletReversal($attemptId: ID!, $phone: String!) { requestWalletReversal(attemptId: $attemptId, phone: $phone) { ...WalletCheckoutFields } } ${CHECKOUT}`
export const RESOLVE_WALLET_INCIDENT = gql`mutation ResolveWalletIncident($id: ID!, $resolution: String!) { resolveWalletIncident(id: $id, resolution: $resolution) }`

export const SAVE_WALLET_ACCOUNT = gql`mutation SaveWalletAccount($input: WalletAccountInput!) { saveWalletAccount(input: $input) { ...WalletSetupFields } } ${SETUP}`
export const RETIRE_WALLET_ACCOUNT = gql`mutation RetireWalletAccount { retireWalletAccount { ...WalletSetupFields } } ${SETUP}`
export const TEST_WALLET_ACCOUNT = gql`mutation TestWalletAccount { testWalletAccount { ok code } }`

export const INSPECT_WALLET_QR = gql`query InspectWalletQr($value: String!) { inspectWalletQr(value: $value) { valid standard merchantName city problem } }`
export const SAVE_WALLET_MANUAL_ACCOUNT = gql`mutation SaveWalletManualAccount($input: WalletManualAccountInput!) { saveWalletManualAccount(input: $input) { ...WalletSetupFields } } ${SETUP}`
export const SET_WALLET_MANUAL_ACTIVE = gql`mutation SetWalletManualActive($active: Boolean!) { setWalletManualActive(active: $active) { ...WalletSetupFields } } ${SETUP}`
export const RETIRE_WALLET_MANUAL_ACCOUNT = gql`mutation RetireWalletManualAccount { retireWalletManualAccount { ...WalletSetupFields } } ${SETUP}`
export const SAVE_WALLET_SETTINGS = gql`mutation SaveWalletSettings($input: WalletSettingsInput!) { saveWalletSettings(input: $input) { ...WalletSetupFields } } ${SETUP}`
export const CONFIRM_WALLET_MANUAL_PAYMENT = gql`mutation ConfirmWalletManualPayment($id: ID!, $input: WalletManualConfirmationInput!) { confirmWalletManualPayment(id: $id, input: $input) { ...WalletCheckoutFields } } ${CHECKOUT}`
