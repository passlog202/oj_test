import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { effectScope } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import { RequestError } from '../api/client'
import { querySubmission } from '../api/judge'
import { questionId, submitId } from '../api/types'
import { rememberAcceptance, useSubmissionPolling } from './useSubmissionPolling'
const id = submitId.parse('12')
const pending = { status: 'PENDING' as const, submitId: id, judgeInfo: null }
const hooks = vi.hoisted(() => {
  vi.stubGlobal('location', new URL('http://localhost'))
  return { mount: () => {}, unmount: () => {} }
})
vi.mock('vue', async (importOriginal) => ({
  ...(await importOriginal<typeof import('vue')>()),
  onMounted: (cb: () => void) => {
    hooks.mount = cb
  },
  onBeforeUnmount: (cb: () => void) => {
    hooks.unmount = cb
  },
}))
vi.mock('../api/judge', () => ({ querySubmission: vi.fn() }))
const query = vi.mocked(querySubmission)
let scope: ReturnType<typeof effectScope>
beforeEach(() => {
  setActivePinia(createPinia())
  vi.useFakeTimers()
  query.mockReset()
  scope = effectScope()
  vi.stubGlobal('document', Object.assign(new EventTarget(), { hidden: false }))
  vi.stubGlobal('window', new EventTarget())
})
afterEach(() => {
  hooks.unmount()
  scope.stop()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})
function start() {
  const polling = scope.run(() => useSubmissionPolling(id))!
  hooks.mount()
  return polling
}
it.each([429, 503])(
  'honors Retry-After on HTTP %i beyond the polling deadline',
  async (httpStatus) => {
    query
      .mockRejectedValueOnce(
        new RequestError('稍后重试', httpStatus, 'api', { retryAfterSeconds: 40 }),
      )
      .mockResolvedValue({
        status: pending,
        metadata: null,
      })
    const polling = start()
    await vi.advanceTimersByTimeAsync(30000)
    expect(query).toHaveBeenCalledTimes(1)
    await polling.refresh()
    expect(query).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(10000)
    await polling.refresh()
    await vi.advanceTimersByTimeAsync(30000)
    expect(query).toHaveBeenCalledTimes(2)
  },
)
it('cancels a hidden in-flight request and discards its late result', async () => {
  let resolve!: (result: Awaited<ReturnType<typeof querySubmission>>) => void
  query.mockImplementationOnce(
    () =>
      new Promise((r) => {
        resolve = r
      }),
  )
  const polling = start()
  Object.assign(document, { hidden: true })
  document.dispatchEvent(new Event('visibilitychange'))
  expect(query.mock.calls[0]?.[2].aborted).toBe(true)
  resolve({ status: pending, metadata: null })
  await vi.advanceTimersByTimeAsync(40000)
  expect(polling.status.value).toBeUndefined()
  expect(query).toHaveBeenCalledTimes(1)
})

it('checks an accepted submission after one second and keeps the existing schedule after a manual check', async () => {
  const metadata = {
    questionId: questionId.parse('1'),
    language: 'java' as const,
    createdAt: '2026-11-24T00:00:00Z',
  }
  query.mockImplementation(async (_id, detail) => ({
    status: { ...pending, status: detail ? 'PENDING' : 'JUDGING' },
    metadata: detail ? metadata : null,
  }))
  rememberAcceptance(id)
  const polling = start()
  await vi.advanceTimersByTimeAsync(999)
  expect(query).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(1)
  expect(query.mock.calls.map(([, detail]) => detail)).toEqual([false, true])
  expect(polling.status.value?.status).toBe('JUDGING')
  expect(polling.metadata.value).toEqual(metadata)
  await vi.advanceTimersByTimeAsync(500)
  await polling.refresh()
  expect(query).toHaveBeenCalledTimes(3)
  await vi.advanceTimersByTimeAsync(1499)
  expect(query).toHaveBeenCalledTimes(3)
  await vi.advanceTimersByTimeAsync(1)
  expect(query).toHaveBeenCalledTimes(4)
  await vi.advanceTimersByTimeAsync(4000)
  expect(query).toHaveBeenCalledTimes(5)
})

it.each(['initial detail', 'background detail'])(
  'fills missing metadata on a terminal manual refresh after a failed %s request',
  async (failure) => {
    const metadata = {
      questionId: questionId.parse('1'),
      language: 'java' as const,
      createdAt: '2026-11-24T00:00:00Z',
    }
    const accepted = {
      status: 'ACCEPTED' as const,
      submitId: id,
      judgeInfo: {
        reasonCode: 'ACCEPTED' as const,
        message: 'accepted',
        time: 1,
        memory: 1,
        passedCount: 1,
        totalCount: 1,
      },
    }
    if (failure === 'background detail') {
      rememberAcceptance(id)
      query.mockResolvedValueOnce({ status: pending, metadata: null })
    }
    query
      .mockRejectedValueOnce(new RequestError('详情读取失败', undefined, 'protocol'))
      .mockResolvedValueOnce({ status: accepted, metadata: null })
      .mockResolvedValueOnce({ status: accepted, metadata })
    const polling = start()
    await vi.advanceTimersByTimeAsync(1000)
    expect(polling.metadata.value).toBeNull()
    await polling.refresh()
    expect(polling.status.value).toEqual(accepted)
    expect(polling.metadata.value).toEqual(metadata)
    expect(polling.canRefresh.value).toBe(false)
    expect(query.mock.calls.slice(-2).map(([, detail]) => detail)).toEqual([false, true])
  },
)

it.each([401, 403, 404])('stops both automatic and manual reads after HTTP %i', async (status) => {
  query.mockRejectedValue(new RequestError('读取失败', status))
  const polling = start()
  await vi.advanceTimersByTimeAsync(30000)
  await polling.refresh()
  expect(query).toHaveBeenCalledTimes(1)
  expect(polling.canRefresh.value).toBe(false)
})
