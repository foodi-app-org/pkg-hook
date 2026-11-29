import { gql } from '@apollo/client'

import { APP_CONFIGURATION_FRAGMENT } from './fragments'

export const UPSERT_CONFIGURATION = gql`
  mutation UpsertConfiguration(
    $input: UpsertConfigurationInput!
  ) {
    upsertConfiguration(input: $input) {
      success
      message
      data {
        ...AppConfigurationFields
      }
    }
  }
  ${APP_CONFIGURATION_FRAGMENT}
`

export const UPSERT_CONFIGURATIONS = gql`
  mutation UpsertConfigurations(
    $inputs: [ConfigurationBulkItemInput!]!
  ) {
    upsertConfigurations(inputs: $inputs) {
      success
      message
      data {
        ...AppConfigurationFields
      }
    }
  }
  ${APP_CONFIGURATION_FRAGMENT}
`

export const RESET_CONFIGURATION = gql`
  mutation ResetConfiguration(
    $scope: ConfigurationScope!
    $componentName: String!
    $key: String!
  ) {
    resetConfiguration(
      scope: $scope
      componentName: $componentName
      key: $key
    ) {
      success
      message
    }
  }
`
