import { downloadBlob } from '../../../utils/downloadBlob'

export const downloadFileFromResponse = async (response: Response, fileName: string) => {
  try {
    if (!response.ok) {
      throw new Error(`Failed to download file: ${response.statusText}`)
    }

    downloadBlob(await response.blob(), fileName)
  } catch (error) {
    console.error('Error downloading file:', error)
    throw error
  }

}