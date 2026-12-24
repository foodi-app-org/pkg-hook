import { downloadBlob } from './downloadBlob'

// Node has no page: only what the download uses is simulated.
describe('downloadBlob', () => {
  const blob = new Blob(['x'])
  const link = { href: '', download: '', click: jest.fn(), remove: jest.fn() }
  const appendChild = jest.fn()
  const original = { document: globalThis.document, createObjectURL: URL.createObjectURL, revokeObjectURL: URL.revokeObjectURL }

  beforeEach(() => {
    jest.useFakeTimers()
    jest.clearAllMocks()
    link.click.mockReset()
    Object.assign(globalThis, { document: { createElement: () => link, body: { appendChild } } })
    URL.createObjectURL = jest.fn(() => 'blob:report')
    URL.revokeObjectURL = jest.fn()
  })
  afterEach(() => {
    jest.useRealTimers()
    Object.assign(globalThis, { document: original.document })
    URL.createObjectURL = original.createObjectURL
    URL.revokeObjectURL = original.revokeObjectURL
  })

  it('downloads with its name and releases the file only later', () => {
    downloadBlob(blob, 'reporte ñ.xlsx')
    expect(link).toMatchObject({ href: 'blob:report', download: 'reporte ñ.xlsx' })
    expect(appendChild).toHaveBeenCalledWith(link)
    expect(link.click).toHaveBeenCalledTimes(1)
    expect(link.remove).toHaveBeenCalledTimes(1)
    jest.advanceTimersByTime(39_999)
    expect(URL.revokeObjectURL).not.toHaveBeenCalled()
    jest.advanceTimersByTime(1)
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:report')
  })

  it('cleans up even when the click fails', () => {
    link.click.mockImplementation(() => { throw new Error('blocked') })
    expect(() => { downloadBlob(blob, 'a.pdf') }).toThrow('blocked')
    expect(link.remove).toHaveBeenCalledTimes(1)
    jest.advanceTimersByTime(40_000)
    expect(URL.revokeObjectURL).toHaveBeenCalledTimes(1)
  })
})
