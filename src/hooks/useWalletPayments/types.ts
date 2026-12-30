/** Cobro con QR. Los importes llegan en centavos, como texto. */
/** VERIFIED: QR por venta, lo confirma el proveedor. MANUAL: QR fijo del comercio, lo confirma una persona. */
export type WalletMode = 'VERIFIED' | 'MANUAL'
export type WalletAttemptStatus = 'REQUESTING' | 'PENDING' | 'RELEASED' | 'APPROVED' | 'CANCELLED' | 'FAILED' | 'REVERSAL_REQUIRED' | 'REVERSING' | 'REVERSED' | 'REVIEW'
export type WalletCheckoutStatus = 'OPEN' | 'COMPLETED' | 'CANCELLED' | 'REVIEW'
export type WalletReceiptStatus = 'HELD' | 'APPLIED' | 'REVIEW' | 'REVERSED' | 'RESOLVED'

export interface WalletAttempt {
  id: string; amountMinor: string; status: WalletAttemptStatus; qrValue: string | null; reference: string
  transactionId: string | null; unconfirmed: boolean; lastCode: string | null; createdAt: string
}
export interface WalletReceipt { id: string; externalId: string; amountMinor: string; status: WalletReceiptStatus; confirmedAt: string; verification: 'PROVIDER' | 'MANUAL'; confirmedBy: string | null }
export interface WalletCheckout {
  id: string; saleReference: string; mode: WalletMode; status: WalletCheckoutStatus; saleTotalMinor: string; walletTotalMinor: string; receivedMinor: string; outstandingMinor: string
  saleId: string | null; problem: string | null; environment: 'QA' | 'PRODUCTION' | null; createdAt: string
  attempt: WalletAttempt | null; attempts: WalletAttempt[]; receipts: WalletReceipt[]
}
export interface WalletPaymentSetup {
  enabled: boolean; environment: 'QA' | 'PRODUCTION' | null; vaultAvailable: boolean
  payId: string | null; merchantCode: string | null; clientHint: string | null; verifiedAt: string | null; version: number | null
  manual: WalletManualAccount | null; settings: WalletSettings; /** Este usuario puede confirmar ingresos a mano. */ canConfirm: boolean
}
/** QR fijo del comercio; `qrValue` es el contenido exacto del código original. */
export interface WalletManualAccount {
  active: boolean; payId: string; qrValue: string; qrName: string | null; holderName: string; businessName: string | null; phone: string | null; businessKey: string | null; verifiedAt: string | null; version: number
}
export interface WalletSettings { allowPartial: boolean; requireReference: boolean; showOnDisplay: boolean; voice: boolean; confirmBy: 'COLLECT' | 'APPROVE'; holdMinutes: number; advancePosting: boolean }
export interface WalletManualAccountInput { payId?: string | null; qrValue: string; holderName: string; businessName?: string | null; phone?: string | null; businessKey?: string | null; beneficiaryVerified: boolean }
export interface WalletQrReading { valid: boolean; standard: string | null; merchantName: string | null; city: string | null; problem: 'EMPTY' | 'TOO_LONG' | 'DAMAGED' | 'FIXED_AMOUNT' | 'FOREIGN' | null }
/** Ingreso que el cajero vio en la cuenta del comercio. */
export interface WalletManualPayment { received: string; reference: string }
export interface WalletIncident { id: string; checkoutId: string | null; attemptId: string | null; kind: string; detail: string | null; at: string }
export interface WalletAccountInput { payId?: string | null; merchantCode: string; clientId: string; clientSecret: string; apiKey: string }
