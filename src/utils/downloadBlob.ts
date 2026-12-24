/** The browser reads the file after the click: releasing it at once can cancel a large download. */
const RELEASE_DELAY_MS = 40_000

/**
 * Saves a file on the user's machine with the browser's own download. Works in Electron too.
 * @param blob - Content.
 * @param fileName - Name with its extension; `download` when empty.
 */
export const downloadBlob = (blob: Blob, fileName: string): void => {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = fileName !== '' ? fileName : 'download'
  document.body.appendChild(link)
  try {
    link.click()
  } finally {
    link.remove()
    setTimeout(() => { URL.revokeObjectURL(url) }, RELEASE_DELAY_MS)
  }
}
