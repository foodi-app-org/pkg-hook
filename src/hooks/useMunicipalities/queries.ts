import { gql } from '@apollo/client'

export const SEARCH_MUNICIPALITIES = gql`
  query searchMunicipalities($search: String, $code: String, $limit: Int) {
    searchMunicipalities(search: $search, code: $code, limit: $limit) {
      code
      name
      department
    }
  }
`
