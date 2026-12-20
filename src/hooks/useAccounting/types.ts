/** Amounts are exact decimal strings ("12345.67") computed by the backend. Never parse them to do math. */
export type AccountType = 'ASSET' | 'LIABILITY' | 'EQUITY' | 'INCOME' | 'COST' | 'EXPENSE'

export interface AccountingAccount {
  id: string
  code: string
  name: string
  type: AccountType
  normalSide: 'DEBIT' | 'CREDIT'
  systemKey: string | null
  active: boolean
  concepts: string[]
}

export interface JournalEntryLine {
  lineNo: number
  accountId: string
  accountCode: string
  accountName: string
  debit: string
  credit: string
  memo: string | null
  sessionId: string | null
  paymentId: string | null
  movementId: string | null
  saleId: string | null
}

export type JournalSourceType =
  | 'SALE_PAYMENT' | 'REFUND_PAYMENT' | 'CASH_MOVEMENT' | 'CASH_OPENING' | 'CASH_CLOSING_VARIANCE' | 'REVERSAL'

export interface JournalEntry {
  id: string
  number: number
  sourceType: JournalSourceType
  sourceId: string
  accountingDate: string
  description: string
  currency: string
  status: string
  reversalOf: string | null
  reversedBy: string | null
  createdBy: string
  postedAt: string
  totalDebit: string
  totalCredit: string
  lines: JournalEntryLine[]
}

export interface TrialBalanceRow {
  accountId: string
  code: string
  name: string
  type: AccountType
  debit: string
  credit: string
  debitBalance: string
  creditBalance: string
}

export interface TrialBalance {
  from: string
  to: string
  rows: TrialBalanceRow[]
  totalDebit: string
  totalCredit: string
  balanced: boolean
}

export interface GeneralLedgerMovement {
  entryId: string
  number: number
  accountingDate: string
  description: string
  debit: string
  credit: string
  balance: string
}

export interface GeneralLedger {
  accountId: string
  code: string
  name: string
  normalSide: 'DEBIT' | 'CREDIT'
  from: string
  to: string
  openingBalance: string
  /** Primeros movimientos del periodo (límite del backend), del más antiguo al más reciente. */
  movements: GeneralLedgerMovement[]
  /** Saldo al cierre del periodo completo, aunque `movements` venga limitado. */
  closingBalance: string
  /** Asientos del periodo que mueven la cuenta: mayor que `movements.length` si la lista está limitada. */
  totalMovements: number
}

export interface AccountingRange {
  from?: string | null
  to?: string | null
}
