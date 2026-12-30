import { gql } from '@apollo/client'

export const GET_TAX_CATEGORIES = gql`
  query taxCategories {
    taxCategories {
      code
      label
      family
      kind
      dianCode
      deductible
      rate
      amountPerUnit
      alert
      alertUntil
    }
  }
`

export const GET_STORE_TAX_PROFILE = gql`
  query storeTaxProfile {
    storeTaxProfile {
      taxEnabled
      activity
      activitySource
      primaryActivityCode
      primaryActivityName
      regime
      regimeSource
      vatResponsible
      exemptProducer
      defaultTaxCode
      pricesIncludeTax
      deliveryTaxable
    }
  }
`

export const GET_TAX_REPORT = gql`
  query taxReport($from: DateTime!, $to: DateTime!) {
    taxReport(from: $from, to: $to) {
      from
      to
      refundsIncluded
      rows {
        taxCode
        label
        family
        kind
        rate
        salesBase
        salesTax
        refundBase
        refundTax
        netBase
        netTax
        saleCount
      }
      totals {
        netBase
        netTax
        byFamily {
          family
          netTax
        }
      }
      unclassified {
        label
        base
        lineCount
        saleCount
      }
      reconciliation {
        balanced
        explanation
        warning
        lines {
          concept
          accountCode
          families
          reportNetTax
          ledgerNetTax
          difference
          timingAdjustment
          unexplainedDifference
        }
      }
    }
  }
`

/** R4.01 (PRD-19): productos sin categoría fiscal propia y el código que heredan. */
export const GET_UNCLASSIFIED_PRODUCTS = gql`
  query unclassifiedProducts($page: Int, $max: Int) {
    unclassifiedProducts(page: $page, max: $max) {
      total
      page
      max
      inheritedTaxCode
      taxEnabled
      products {
        pId
        pName
      }
    }
  }
`
