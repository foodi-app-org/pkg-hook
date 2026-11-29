import { gql } from '@apollo/client'

export const APP_CONFIGURATION_FRAGMENT = gql`
  fragment AppConfigurationFields on AppConfiguration {
    __typename
    id
    scope
    componentName
    key
    value
    description
    version
    createdAt
    updatedAt
  }
`
