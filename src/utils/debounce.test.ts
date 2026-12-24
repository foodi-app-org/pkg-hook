import { debounce } from './debounce'

describe('debounce', () => {
  beforeEach(() => { jest.useFakeTimers() })
  afterEach(() => { jest.useRealTimers() })

  it('runs once, with the last change, when the calls stop', () => {
    const save = jest.fn()
    const later = debounce(save, 3000)
    later('a')
    jest.advanceTimersByTime(2999)
    later('b')
    jest.advanceTimersByTime(2999)
    expect(save).not.toHaveBeenCalled()
    jest.advanceTimersByTime(1)
    expect(save.mock.calls).toEqual([['b']])
  })

  it('works again after running', () => {
    const save = jest.fn()
    const later = debounce(save, 100)
    later(1)
    jest.advanceTimersByTime(100)
    later(2)
    jest.advanceTimersByTime(100)
    expect(save.mock.calls).toEqual([[1], [2]])
  })

  it('each delayed function has its own wait', () => {
    const first = jest.fn()
    const second = jest.fn()
    debounce(first, 100)()
    debounce(second, 100)()
    jest.advanceTimersByTime(100)
    expect(first).toHaveBeenCalledTimes(1)
    expect(second).toHaveBeenCalledTimes(1)
  })
})
