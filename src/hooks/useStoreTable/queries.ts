import { gql } from '@apollo/client'

export const STORE_TABLES_QUERY = gql`
  query {
    storeTables {
      tableId
      tableName
      seats
      section
      tableState
      createdAt
      updatedAt
    }
  }
`
