import { gql } from '@apollo/client'

const PROFILE_FIELDS = `
  id
  vatResponsible
  incResponsible
  largeTaxpayer
  selfWithholder
  simpleRegime
  invoicingObligation
  validFrom
  validTo
  actorId
  reason
  createdAt
`

const THIRD_PARTY_FIELDS = `
  id
  kind
  docType
  docNumber
  dv
  name
  tradeName
  email
  phone
  address
  municipalityCode
  contactName
  paymentTermDays
  isSupplier
  isCustomer
  notes
  status
  createdAt
  updatedAt
  currentProfile { ${PROFILE_FIELDS} }
`

export const GET_THIRD_PARTIES = gql`
  query thirdParties($search: String, $role: String, $status: String, $limit: Int, $offset: Int) {
    thirdParties(search: $search, role: $role, status: $status, limit: $limit, offset: $offset) {
      success
      message
      code
      total
      items { ${THIRD_PARTY_FIELDS} }
    }
  }
`

// Mismo nombre de operación para que las mutaciones actualicen también el directorio abierto.
// Los selectores sencillos conservan su consulta y no solicitan conteos por estado.
export const GET_THIRD_PARTY_DIRECTORY = gql`
  query thirdParties(
    $search: String, $role: String, $status: String, $limit: Int, $offset: Int,
    $paymentTerm: String, $taxFlag: String, $sortBy: String, $sortDirection: String
  ) {
    thirdParties(
      search: $search, role: $role, status: $status, limit: $limit, offset: $offset,
      paymentTerm: $paymentTerm, taxFlag: $taxFlag, sortBy: $sortBy, sortDirection: $sortDirection
    ) {
      success message code total activeTotal archivedTotal
      items { ${THIRD_PARTY_FIELDS} }
    }
  }
`

export const GET_THIRD_PARTY = gql`
  query thirdParty($id: ID!) {
    thirdParty(id: $id) { success message code thirdParty { ${THIRD_PARTY_FIELDS} } }
  }
`

export const GET_THIRD_PARTY_TAX_PROFILES = gql`
  query thirdPartyTaxProfiles($thirdPartyId: ID!) {
    thirdPartyTaxProfiles(thirdPartyId: $thirdPartyId) { success message code profiles { ${PROFILE_FIELDS} } }
  }
`

export const CREATE_THIRD_PARTY = gql`
  mutation createThirdParty($input: ThirdPartyInput!, $profile: ThirdPartyTaxFlagsInput) {
    createThirdParty(input: $input, profile: $profile) { success message code thirdParty { ${THIRD_PARTY_FIELDS} } }
  }
`

export const UPDATE_THIRD_PARTY = gql`
  mutation updateThirdParty($id: ID!, $input: ThirdPartyInput!, $expectedUpdatedAt: String) {
    updateThirdParty(id: $id, input: $input, expectedUpdatedAt: $expectedUpdatedAt) { success message code thirdParty { ${THIRD_PARTY_FIELDS} } }
  }
`

export const ARCHIVE_THIRD_PARTY = gql`
  mutation archiveThirdParty($id: ID!, $confirmPending: Boolean) {
    archiveThirdParty(id: $id, confirmPending: $confirmPending) { success message code thirdParty { id status } }
  }
`

export const RESTORE_THIRD_PARTY = gql`
  mutation restoreThirdParty($id: ID!) {
    restoreThirdParty(id: $id) { success message code thirdParty { id status } }
  }
`

export const SCHEDULE_THIRD_PARTY_TAX_PROFILE = gql`
  mutation scheduleThirdPartyTaxProfile($thirdPartyId: ID!, $input: ThirdPartyTaxProfileInput!, $correctsVersionId: ID) {
    scheduleThirdPartyTaxProfile(thirdPartyId: $thirdPartyId, input: $input, correctsVersionId: $correctsVersionId) { success message code profiles { ${PROFILE_FIELDS} } }
  }
`

export const GET_SUPPLIER_PRODUCT_COUNTS = gql`
  query supplierProductCounts($thirdPartyIds: [ID!]!) {
    supplierProductCounts(thirdPartyIds: $thirdPartyIds) { success message code items { thirdPartyId total } }
  }
`
