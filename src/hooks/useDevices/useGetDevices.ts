import { useQuery } from '@apollo/client'

import { GET_ALL_DEVICES } from './queries'

import type { DeviceUser } from 'typesdefs'


/** A listed device with the account that signed in on it (owner view lists every account). */
export type ListedDeviceUser = Omit<DeviceUser, 'dState'> & {
  /** GraphQL `Int` (the shared typedef says string). */
  dState: number
  userId?: string | null
  userName?: string | null
  userEmail?: string | null
  /** Signed in with the account asking. */
  mine?: boolean | null
}

interface UseDevicesOptions {
  /** This browser's fingerprint: an employee then gets only this device. */
  deviceId?: string | null
  /** Wait (e.g. until the fingerprint is known) instead of querying. */
  skip?: boolean
}

export const useDevices = ({ deviceId = null, skip = false }: UseDevicesOptions = {}) => {
  const { data, loading, error } = useQuery<{ getDeviceUsers?: ListedDeviceUser[] | null }>(GET_ALL_DEVICES, {
    variables: { deviceId },
    skip,
    onError: (error) => {
      console.error(error)
    }
  })

  // Función para formatear la fecha
  // const { formatDateInTimeZone } = useFormatDate({})

  const listDevices = Array.isArray(data?.getDeviceUsers)
    ? data?.getDeviceUsers.map((device: ListedDeviceUser): ListedDeviceUser => {
      // const formattedDate = formatDateInTimeZone(device.createdAt)
      return {
        ...device
        // createdAt: formattedDate
      }
    })
    : []
  return {
    data: listDevices,
    loading,
    // A failed query must not read as an empty list.
    error: error ?? null
  }
}
