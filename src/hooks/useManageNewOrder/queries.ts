import { gql } from '@apollo/client'

export const INBOX_COMMERCIAL_SUMMARY = gql`
  fragment InboxCommercialSummary on StoreOrders {
    idStore pCodeRef channel itemsCount
    shoppingCarts { shoppingCartId cantProducts }
    table { tableName section }
    client { clientName clientLastName }
    settlement { state refundPending }
    boardColumnId
    financials {
      currency breakdownVerified
      exact { payableTotal discountAmount }
      tax { exact { includedTotal addedTotal } }
    }
  }
`

