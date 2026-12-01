import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { effectScope } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import { RequestError } from '../api/client'
import { querySubmission, querySubmissionProgress, streamSubmissionProgress } from '../api/judge'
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
  streamSubmissionProgress: vi.fn(),
}))
const detail = vi.mocked(querySubmission)
const progress = vi.mocked(querySubmissionProgress)
const stream = vi.mocked(streamSubmissionProgress)
let scope: ReturnType<typeof effectScope>

beforeEach(() => {
  setActivePinia(createPinia())
  vi.useFakeTimers()
  detail.mockReset()
  progress.mockReset()
  stream.mockReset()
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

it('delivers SSE progress updates and loads detail on RESULT_READY without polling', async () => {
  rememberAcceptance(id)
  stream.mockImplementationOnce(async (_submitId, onEvent) => {
    onEvent({ submitId: id, progressCode: 'SANDBOX_ACCEPTED' })
    onEvent(ready)
    return true
  })
  detail.mockResolvedValueOnce(accepted)

  const polling = start()
  await vi.advanceTimersByTimeAsync(0)

  expect(stream).toHaveBeenCalledTimes(1)
  expect(progress).not.toHaveBeenCalled()
  expect(detail).toHaveBeenCalledExactlyOnceWith(id, true, expect.any(AbortSignal))
  expect(polling.status.value).toEqual(accepted.status)
  expect(polling.metadata.value).toEqual(accepted.metadata)
  expect(polling.canRefresh.value).toBe(false)
})

it('falls back to polling when SSE stream fails with a transient error', async () => {
  stream.mockRejectedValueOnce(new RequestError('SSE failed', 503))
  progress.mockResolvedValueOnce(ready)
  detail.mockResolvedValueOnce(accepted)

  const polling = start()
  await vi.advanceTimersByTimeAsync(0)
  await vi.advanceTimersByTimeAsync(500)

  expect(stream).toHaveBeenCalledTimes(1)
  expect(progress).toHaveBeenCalledTimes(1)
  expect(detail).toHaveBeenCalledExactlyOnceWith(id, true, expect.any(AbortSignal))
  expect(polling.status.value).toEqual(accepted.status)
})
