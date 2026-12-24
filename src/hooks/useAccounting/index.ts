import { useMutation, useQuery } from '@apollo/client'
import { useCallback, useState } from 'react'

import * as Q from './queries'

import type {
  AccountingAccount, AccountingRange, GeneralLedger, JournalEntry, TrialBalance
} from './types'

export * from './types'
export * from './queries'

/**
 * Read-only access to the books. The backend computes every figure; these
 * hooks only fetch and paginate. They require the cash 'audit' permission.
 */
const options = { fetchPolicy: 'cache-and-network' as const, notifyOnNetworkStatusChange: true }

export const useAccountingAccounts = (enabled = true) =>
  useQuery<{ accountingAccounts: AccountingAccount[] }>(Q.ACCOUNTING_ACCOUNTS, { ...options, skip: !enabled })

/**
 * R7.10: edita el mapeo concepto → cuenta; devuelve el plan de cuentas actualizado.
 * @returns Mutación de Apollo y su estado.
 */
export const useUpdateAccountingMapping = () =>
  useMutation<{ updateAccountingMapping: AccountingAccount[] }, { input: { concept: string, accountId: string, reason: string, expectedAccountId?: string } }>(
    Q.UPDATE_ACCOUNTING_MAPPING, { refetchQueries: [{ query: Q.ACCOUNTING_ACCOUNTS }] })

export const useTrialBalance = (range: AccountingRange, enabled = true) =>
  useQuery<{ trialBalance: TrialBalance }>(Q.TRIAL_BALANCE, { ...options, variables: range, skip: !enabled })

export const useGeneralLedger = (accountId: string | null, range: AccountingRange, enabled = true) =>
  useQuery<{ generalLedger: GeneralLedger }>(Q.GENERAL_LEDGER, {
    ...options, variables: { accountId, ...range }, skip: !enabled || !accountId
  })

export const useJournalEntry = (id: string | null, enabled = true) =>
  useQuery<{ journalEntry: JournalEntry | null }>(Q.JOURNAL_ENTRY, { ...options, variables: { id }, skip: !enabled || !id })

const PAGE = 50

/**
 * Journal (libro diario), newest first, with cursor pagination by entry number.
 * `loadMore` appends the next page; `hasMore` is false once a short page arrives.
 * @param range Rango contable consultado.
 * @param enabled Activa la consulta.
 * @returns Asientos, paginación y estado de la consulta.
 */
export function useJournalEntries (range: AccountingRange, enabled = true) {
  const [hasMore, setHasMore] = useState(true)
  const query = useQuery<{ journalEntries: JournalEntry[] }>(Q.JOURNAL_ENTRIES, {
    ...options,
    variables: { ...range, limit: PAGE },
    skip: !enabled,
    onCompleted: data => { setHasMore((data?.journalEntries?.length ?? 0) === PAGE) }
  })
  const entries = query.data?.journalEntries ?? []
  const last = entries[entries.length - 1]

  const loadMore = useCallback(async () => {
    if (!last || !hasMore) return
    const next = await query.fetchMore({
      variables: { ...range, limit: PAGE, before: last.number },
      updateQuery: (previous, { fetchMoreResult }) => ({
        journalEntries: [...(previous?.journalEntries ?? []), ...(fetchMoreResult?.journalEntries ?? [])]
      })
    })
    setHasMore((next.data?.journalEntries?.length ?? 0) === PAGE)
  }, [hasMore, last, query, range])

  return { ...query, entries, hasMore, loadMore }
}
