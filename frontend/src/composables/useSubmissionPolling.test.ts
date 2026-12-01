import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { effectScope } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import { RequestError } from '../api/client'
import { querySubmission, querySubmissionProgress } from '../api/judge'
import { questionId, submitId } from '../api/types'
import { rememberAcceptance, useSubmissionPolling } from './useSubmissionPolling'

const id = submitId.parse('12')
const ready = { submitId: id, progressCode: 'RESULT_READY' as const }
const accepted = {
  status: {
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
  },
  metadata: {
    questionId: questionId.parse('1'),
    language: 'java' as const,
    createdAt: '2026-11-24T00:00:00Z',
  },
}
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
vi.mock('../api/judge', () => ({
  querySubmission: vi.fn(),
  querySubmissionProgress: vi.fn(),
  streamSubmissionProgress: undefined,
}))
const detail = vi.mocked(querySubmission)
const progress = vi.mocked(querySubmissionProgress)
let scope: ReturnType<typeof effectScope>

beforeEach(() => {
  setActivePinia(createPinia())
  vi.useFakeTimers()
  detail.mockReset()
  progress.mockReset()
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

it('immediately starts waiting and reads details only after the ready code', async () => {
  rememberAcceptance(id)
  progress
    .mockResolvedValueOnce({ submitId: id, progressCode: 'SANDBOX_ACCEPTED' })
    .mockResolvedValueOnce(ready)
  detail.mockResolvedValueOnce(accepted)
  const polling = start()
  expect(progress).toHaveBeenCalledWith(id, 3000, expect.any(AbortSignal))
  await vi.advanceTimersByTimeAsync(0)
  expect(polling.status.value?.status).toBe('JUDGING')
  expect(detail).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(500)
  expect(detail).toHaveBeenCalledExactlyOnceWith(id, true, expect.any(AbortSignal))
  expect(polling.status.value).toEqual(accepted.status)
  expect(polling.metadata.value).toEqual(accepted.metadata)
  expect(polling.canRefresh.value).toBe(false)
})

it.each([429, 503])('honors Retry-After on HTTP %i beyond the polling deadline', async (code) => {
  progress
    .mockRejectedValueOnce(new RequestError('稍后重试', code, 'api', { retryAfterSeconds: 40 }))
    .mockResolvedValueOnce(ready)
  detail.mockResolvedValueOnce(accepted)
  const polling = start()
  await vi.advanceTimersByTimeAsync(30000)
  expect(progress).toHaveBeenCalledTimes(1)
  await polling.refresh()
  expect(progress).toHaveBeenCalledTimes(1)
  await vi.advanceTimersByTimeAsync(10000)
  await polling.refresh()
  expect(progress).toHaveBeenLastCalledWith(id, 0, expect.any(AbortSignal))
  expect(detail).toHaveBeenCalledTimes(1)
})

it('cancels a hidden in-flight request and discards its late readiness signal', async () => {
  let resolve!: (result: Awaited<ReturnType<typeof querySubmissionProgress>>) => void
  progress.mockImplementationOnce(
    () =>
      new Promise((r) => {
        resolve = r
      }),
  )
  const polling = start()
  Object.assign(document, { hidden: true })
  document.dispatchEvent(new Event('visibilitychange'))
  expect(progress.mock.calls[0]?.[2].aborted).toBe(true)
  resolve(ready)
  await vi.advanceTimersByTimeAsync(40000)
  expect(polling.status.value).toBeUndefined()
  expect(progress).toHaveBeenCalledTimes(1)
  expect(detail).not.toHaveBeenCalled()
})

it('can retry when detail retrieval fails after receiving the ready code', async () => {
  progress.mockResolvedValue(ready)
  detail
    .mockRejectedValueOnce(new RequestError('读取失败', undefined, 'protocol'))
    .mockResolvedValueOnce(accepted)
  const polling = start()
  await vi.advanceTimersByTimeAsync(0)
  expect(polling.metadata.value).toBeNull()
  await polling.refresh()
  expect(polling.status.value).toEqual(accepted.status)
  expect(polling.metadata.value).toEqual(accepted.metadata)
})

it.each([401, 403, 404])('stops both automatic and manual reads after HTTP %i', async (code) => {
  progress.mockRejectedValue(new RequestError('读取失败', code))
  const polling = start()
  await vi.advanceTimersByTimeAsync(30000)
  await polling.refresh()
  expect(progress).toHaveBeenCalledTimes(1)
  expect(detail).not.toHaveBeenCalled()
  expect(polling.canRefresh.value).toBe(false)
})
