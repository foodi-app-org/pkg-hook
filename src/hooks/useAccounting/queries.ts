import { gql } from '@apollo/client'

const entry = gql`
  fragment JournalEntryFields on JournalEntry {
    id number sourceType sourceId accountingDate description currency status
    reversalOf reversedBy createdBy postedAt totalDebit totalCredit
    lines { lineNo accountId accountCode accountName debit credit memo sessionId paymentId movementId saleId }
  }
`

export const ACCOUNTING_ACCOUNTS = gql`
  query accountingAccounts {
    accountingAccounts { id code name type normalSide systemKey active concepts }
  }
`

export const JOURNAL_ENTRIES = gql`
  ${entry}
  query journalEntries($from: String, $to: String, $before: Int, $limit: Int, $sourceId: String) {
    journalEntries(from: $from, to: $to, before: $before, limit: $limit, sourceId: $sourceId) { ...JournalEntryFields }
  }
`

export const JOURNAL_ENTRY = gql`
  ${entry}
  query journalEntry($id: ID!) {
    journalEntry(id: $id) { ...JournalEntryFields }
  }
`

export const TRIAL_BALANCE = gql`
  query trialBalance($from: String, $to: String) {
    trialBalance(from: $from, to: $to) {
      from to totalDebit totalCredit balanced
      rows { accountId code name type debit credit debitBalance creditBalance }
    }
  }
`

export const GENERAL_LEDGER = gql`
  query generalLedger($accountId: ID!, $from: String, $to: String, $limit: Int) {
    generalLedger(accountId: $accountId, from: $from, to: $to, limit: $limit) {
      accountId code name normalSide from to openingBalance closingBalance totalMovements
      movements { entryId number accountingDate description debit credit balance }
    }
  }
`

/** R7.10: cambia la cuenta de un concepto (solo asientos futuros). Requiere propietario o finance.update. */
export const UPDATE_ACCOUNTING_MAPPING = gql`
  mutation updateAccountingMapping($input: UpdateAccountingMappingInput!) {
    updateAccountingMapping(input: $input) { id code name type normalSide systemKey active concepts }
  }
`
