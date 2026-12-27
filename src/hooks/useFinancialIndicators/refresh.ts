import type { ApolloClient } from '@apollo/client'

/**
 * Active queries whose result depends on sales, refunds or cancellations.
 * Refreshed selectively after a confirmed financial change; inactive queries
 * are not refetched (they read fresh data when mounted again). Cache policies
 * are not touched globally.
 */
export const FINANCIAL_QUERY_NAMES = [
  // Ventas, devoluciones y cancelaciones
  'getTodaySales',
  'GetSalesAmountToday',
  'GetSalesIndicators',
  'GetFinancialActivity',
  'getAllSalesStore',
  'getSalesStoreBoard',
  'getOneSalesStore',
  'GetSaleRefunds',
  'GetPendingSaleRefunds',
  'SalesReconciliation',
  'totalSales',
  'getTotalSalesSold',
  // Tablero (cada tarjeta tiene su propia operación; la prueba de deriva exige cubrirlas todas)
  'GetDashboardSummary',
  'GetDashboardSalesTrend',
  'GetDashboardSalesTrendMetrics',
  'GetDashboardProfitability',
  'GetDashboardSalesByCategory',
  'GetDashboardTopProducts',
  'GetDashboardRecentOrders',
  // Contabilidad (ProfitAndLoss vive en el front)
  'journalEntries',
  'journalEntry',
  'trialBalance',
  'generalLedger',
  'ProfitAndLoss',
  'taxReport',
  // Compras, proveedores e inventario valorizado
  'supplierInvoices',
  'supplierInvoiceSummary',
  'pendingReceiptLines',
  'supplierPayables',
  'supplierPayments',
  'supplierPaymentLedger',
  'supplierSettlementQuote',
  'supplierPaymentSettlement',
  'purchaseOrders',
  'purchaseOrder',
  'purchaseOrderSummary',
  'purchaseTrend',
  'goodsReceipts',
  'goodsReceipt',
  'goodsReceiptMovements',
  'goodsReceiptsSummary',
  'inventoryValuations',
  'productInventoryDetail'
] as const

const FINANCIAL_QUERY_SET: ReadonlySet<string> = new Set(FINANCIAL_QUERY_NAMES)

/**
 * Never throws: a failed UI refresh must not look like a failed financial operation.
 * @param client
 */
export async function refreshFinancialViews (client: ApolloClient<object>): Promise<void> {
  try {
    // Solo las consultas montadas cuyo nombre es financiero: con include: [nombres] Apollo advierte por cada nombre
    // de la lista que no esté montado en la vista actual.
    await client.refetchQueries({ include: 'active', onQueryUpdated: query => FINANCIAL_QUERY_SET.has(query.queryName ?? '') })
  } catch (error) {
    console.warn('[financial] refresh of financial views failed; data stays as last read', error)
  }
}

const FINANCIAL_TOPICS = new Set(['SALES', 'PAYMENTS', 'ACCOUNTING'])

/**
 * Turns committed cash signals into refreshes: CHANGE signals carrying a financial topic (ACCOUNTING = any journal
 * posting) and every READY after the first (reconnection) count; a burst within `debounceMs` yields one refresh.
 * @param refresh - Called once per burst.
 * @param debounceMs - Quiet time before refreshing.
 * @returns Signal handler.
 */
export function createFinancialSignalHandler (refresh: () => void, debounceMs = 300) {
  let timer: ReturnType<typeof setTimeout> | null = null
  let readyCount = 0
  const schedule = (): void => {
    if (timer) clearTimeout(timer)
    timer = setTimeout(() => { timer = null; refresh() }, debounceMs)
  }

  return (event: { kind: string, topics: readonly string[] }): void => {
    // El primer READY coincide con la carga inicial; uno posterior es una reconexión y lo ocurrido mientras el
    // socket estuvo caído no llegó como señal: se relee una vez.
    if (event.kind === 'READY') { if (++readyCount > 1) schedule(); return }
    if (event.kind !== 'CHANGE' || !event.topics.some(topic => FINANCIAL_TOPICS.has(topic))) return
    schedule()
  }
}
