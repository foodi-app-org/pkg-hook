import { gql } from '@apollo/client'

export const GET_PAGINATED_CATEGORY_PRODUCTS = gql`
  query CatProductsPaginated(
    $page: Int
    $max: Int
    $search: String
    $pState: Int
    $mode: String
    $cursor: String
    $sort: [CategorySortInput!]
  ) {
    catProductsPaginated(
      page: $page
      max: $max
      search: $search
      pState: $pState
      mode: $mode
      cursor: $cursor
      sort: $sort
    ) {
      success
      message
      data {
        carProId
        idStore
        pName
        ProDescription
        ProImage
        pState
        productCount
        createdAt
        updatedAt
      }
      pagination {
        totalRecords
        totalPages
        currentPage
        pageSize
        mode
      }
      nextCursor
      stateCounts {
        total
        active
        inactive
        archived
      }
    }
  }
`
