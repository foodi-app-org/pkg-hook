import { gql } from '@apollo/client'

const PARTY_FIELDS = `
  person
  documentCode
  documentNumber
  verificationDigit
  legalName
  tradeName
  responsibilities
  taxScheme
  economicActivity
  email
  phone
  address { municipalityCode municipality department postalCode line }
`

const DOCUMENT_FIELDS = `
  id
  docType
  environment
  number
  code
  status
  contingency
  saleId
  reference
  payable
  taxes
  messages
  statusCode
  attempts
  nextAttemptAt
  issuedAt
  acceptedAt
  reissuable
  deliverable
  versionUnconfirmed
  cursor
`

const INTENT_FIELDS = `
  id
  sourceKind
  sourceId
  environment
  manualNoteAllowed
  reference
  status
  reasons { code message rule }
  createdAt
  cursor
`

const RESULT_FIELDS = 'success message code'

export const GET_FISCAL_SETUP = gql`
  query fiscalSetup {
    fiscalSettings {
      enabled
      environment
      activatedAt
      defaultDocument
      courtesyPolicy
      issuer { ${PARTY_FIELDS} }
      softwareId
      softwareName
      manufacturerId
      manufacturerName
      testSetId
      emailDelivery
    }
    fiscalReadiness {
      ready
      checks { code label done }
      certificate
      simulated
      mailConfigured
    }
    fiscalRanges {
      id
      docType
      environment
      resolution
      prefix
      fromNumber
      toNumber
      nextNumber
      validFrom
      validTo
      active
      alerts
    }
  }
`

export const GET_FISCAL_ENABLED = gql`
  query fiscalEnabled {
    fiscalEnabled
  }
`

export const GET_FISCAL_DOCUMENTS = gql`
  query fiscalDocuments($status: FiscalDocumentStatus, $docType: FiscalDocumentType, $after: String, $limit: Int) {
    fiscalDocuments(status: $status, docType: $docType, after: $after, limit: $limit) { ${DOCUMENT_FIELDS} }
  }
`

export const GET_FISCAL_INTENTS = gql`
  query fiscalIntents($status: FiscalIntentStatus!, $after: String, $limit: Int) {
    fiscalIntents(status: $status, after: $after, limit: $limit) { ${INTENT_FIELDS} }
  }
`

export const GET_FISCAL_STATUS_COUNTS = gql`
  query fiscalStatusCounts {
    fiscalStatusCounts { status total }
  }
`

export const GET_FISCAL_ATTENTION = gql`
  query fiscalAttention {
    fiscalAttention { blocked rejected unsent unsentSince unsentReason deliveryFailed alerts { code message rule } }
  }
`

export const GET_FISCAL_DOCUMENT = gql`
  query fiscalDocument($id: ID!) {
    fiscalDocument(id: $id) {
      ${DOCUMENT_FIELDS}
      transmissions { id operation outcome statusCode messages startedAt endedAt }
      deliveries { id source recipient status message createdAt endedAt }
    }
    fiscalRepresentation(id: $id) {
      title
      number
      codeName
      code
      issueDate
      issueTime
      verificationUrl
      reference
      notice
      authorization { resolution prefix validFrom validTo from to }
      issuer { name tradeName id address responsibilities }
      customer { name tradeName id address responsibilities email }
      lines { code description quantity gross discount net free tax taxName taxRate }
      taxes { name rate base amount }
      charges { reason amount }
      subtotal
      discountTotal
      taxTotal
      total
      corrects { number code reason }
      payment { form means dueDate }
      software { name manufacturer manufacturerId }
      pos { register cashier }
    }
  }
`

export const GET_FISCAL_DOCUMENT_XML = gql`
  query fiscalDocumentXml($id: ID!) {
    fiscalDocumentXml(id: $id)
  }
`

export const GET_FISCAL_SALE_STATE = gql`
  query fiscalSaleState($reference: String!) {
    fiscalSaleState(reference: $reference) {
      enabled
      intent { ${INTENT_FIELDS} }
      adjustments { ${INTENT_FIELDS} }
      documents { ${DOCUMENT_FIELDS} }
    }
  }
`

export const GET_FISCAL_CUSTOMER = gql`
  query fiscalCustomer($clientId: ID!) {
    fiscalCustomer(clientId: $clientId) { ${PARTY_FIELDS} }
  }
`

export const GET_FISCAL_PERIOD_SUMMARY = gql`
  query fiscalPeriodSummary($from: String!, $to: String!) {
    fiscalPeriodSummary(from: $from, to: $to) { docType environment status documents payable taxes }
  }
`

export const READ_RECEIVED_FISCAL_DOCUMENT = gql`
  query readReceivedFiscalDocument($xml: String!) {
    readReceivedFiscalDocument(xml: $xml) {
      kind
      typeCode
      number
      prefix
      code
      issueDate
      dueDate
      currency
      supplier { documentNumber name }
      customer { documentNumber name }
      lines { code description quantity unit unitPrice net taxes { scheme rate amount } }
      subtotal
      taxTotal
      total
      declaredValidated
      warnings
    }
  }
`

export const UPDATE_FISCAL_SETTINGS = gql`
  mutation updateFiscalSettings($input: FiscalSettingsInput!) {
    updateFiscalSettings(input: $input) { ${RESULT_FIELDS} }
  }
`

export const SET_FISCAL_ENABLED = gql`
  mutation setFiscalEnabled($enabled: Boolean!) {
    setFiscalEnabled(enabled: $enabled) { ${RESULT_FIELDS} }
  }
`

export const CREATE_FISCAL_RANGE = gql`
  mutation createFiscalRange($input: FiscalRangeInput!) {
    createFiscalRange(input: $input) { ${RESULT_FIELDS} }
  }
`

export const CLOSE_FISCAL_RANGE = gql`
  mutation closeFiscalRange($id: ID!) {
    closeFiscalRange(id: $id) { ${RESULT_FIELDS} }
  }
`

export const RECONCILE_FISCAL_RANGE = gql`
  mutation reconcileFiscalRange($id: ID!, $nextNumber: String!) {
    reconcileFiscalRange(id: $id, nextNumber: $nextNumber) { ${RESULT_FIELDS} }
  }
`

export const SET_FISCAL_CUSTOMER = gql`
  mutation setFiscalCustomer($clientId: ID!, $party: FiscalPartyInput!) {
    setFiscalCustomer(clientId: $clientId, party: $party) { ${RESULT_FIELDS} }
  }
`

export const RETRY_FISCAL_INTENT = gql`
  mutation retryFiscalIntent($id: ID!) {
    retryFiscalIntent(id: $id) { ${RESULT_FIELDS} }
  }
`

export const REISSUE_FISCAL_DOCUMENT = gql`
  mutation reissueFiscalDocument($id: ID!) {
    reissueFiscalDocument(id: $id) { ${RESULT_FIELDS} }
  }
`

export const GET_FISCAL_DOCUMENT_PACKAGE = gql`
  query fiscalDocumentPackage($id: ID!) {
    fiscalDocumentPackage(id: $id) { fileName content }
  }
`

export const SEND_FISCAL_DOCUMENT = gql`
  mutation sendFiscalDocument($id: ID!, $email: String) {
    sendFiscalDocument(id: $id, email: $email) { ${RESULT_FIELDS} }
  }
`

export const AUTHORIZE_FISCAL_CREDENTIAL = gql`
  mutation authorizeFiscalCredential {
    authorizeFiscalCredential { success message grant }
  }
`
