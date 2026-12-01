import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { RequestError } from '../api/client'
import {
  querySubmission,
  querySubmissionProgress,
  streamSubmissionProgress,
  type JudgeStatus,
} from '../api/judge'
import { useSessionStore } from '../stores/session'

let acceptance: { id: string; time: number } | null = null
export function rememberAcceptance(id: string) {
  acceptance = { id, time: performance.now() }
}

export function useSubmissionPolling(id: string, query = querySubmission) {
  const session = useSessionStore()
  const accepted = acceptance?.id === id ? acceptance.time : undefined
  acceptance = null
  const deadline = (accepted ?? performance.now()) + 30000
  const status = ref<JudgeStatus>()
  const metadata = ref<Awaited<ReturnType<typeof querySubmission>>['metadata']>(null)
  const error = ref('')
  const traceId = ref<string>()
  const busy = ref(false)
  const hidden = ref(false)
  const cooldown = ref(false)
  const stopReason = ref<'window' | 'terminal' | 'access' | 'protocol' | 'cancelled'>()
  let next = performance.now()
  let retryUntil = 0
  let attempt = 0
  let sseDisabled = typeof streamSubmissionProgress !== 'function'
  let task: { controller: AbortController; manual: boolean } | undefined
  let timer: ReturnType<typeof setTimeout>, limit: ReturnType<typeof setTimeout>

  function clearStatus() {
    task?.controller.abort()
    task = undefined
    busy.value = false
  }

  function finish(reason: NonNullable<typeof stopReason.value>) {
    stopReason.value = reason
    clearTimeout(limit)
  }

  function expire() {
    if (!stopReason.value) finish('window')
    if (task && !task.manual) clearStatus()
    schedule()
  }

  function schedule() {
    clearTimeout(timer)
    if (hidden.value || busy.value || stopReason.value === 'cancelled') return
    const now = performance.now()
    const retryDelay = retryUntil - now
    cooldown.value = retryDelay > 0
    if (!stopReason.value && (now >= deadline || next >= deadline)) finish('window')
    const delay = stopReason.value ? retryDelay : Math.max(next - now, retryDelay)
    if (delay > 0) timer = setTimeout(schedule, Math.min(delay, 2147483647))
    else if (!stopReason.value) void run(false)
  }

  function errorBackoff() {
    attempt++
    return attempt === 1 ? 2000 : attempt === 2 ? 4000 : 4000 + Math.random() * 500
  }

  async function run(manual: boolean) {
    if (busy.value || hidden.value || performance.now() < retryUntil) return
    if (stopReason.value && (!manual || !['window', 'protocol'].includes(stopReason.value))) return
    if (!manual && performance.now() >= deadline) {
      expire()
      return
    }
    clearTimeout(timer)
    const current = { controller: new AbortController(), manual }
    task = current
    busy.value = true
    try {
      let progressReady = false
      if (!manual && !sseDisabled) {
        try {
          progressReady = await streamSubmissionProgress(
            id,
            (event) => {
              if (task !== current) return
              if (event.progressCode !== 'RESULT_READY') {
                status.value = {
                  submitId: event.submitId,
                  status: event.progressCode === 'QUEUED' ? 'PENDING' : 'JUDGING',
                  judgeInfo: null,
                }
                attempt = 0
                error.value = ''
              }
            },
            current.controller.signal,
          )
        } catch (streamCause) {
          if (task !== current) return
          if (
            streamCause instanceof RequestError &&
            [401, 403, 404].includes(streamCause.status ?? 0)
          ) {
            throw streamCause
          }
          // Fall back to HTTP polling when SSE is unavailable or interrupted.
          sseDisabled = true
        }
        if (task !== current) return
      }
      if (!progressReady) {
        const waitMs = manual
          ? 0
          : Math.min(3000, Math.max(0, Math.floor(deadline - performance.now())))
        const progress = await querySubmissionProgress(id, waitMs, current.controller.signal)
        if (task !== current) return
        if (progress.progressCode === 'RESULT_READY') {
          progressReady = true
        } else {
          status.value = {
            submitId: progress.submitId,
            status: progress.progressCode === 'QUEUED' ? 'PENDING' : 'JUDGING',
            judgeInfo: null,
          }
          attempt = 0
          if (!manual) next = performance.now() + 350 + Math.random() * 150
        }
      }
      if (progressReady) {
        const result = await query(id, true, current.controller.signal)
        if (task !== current) return
        if (!result.metadata || !result.status.judgeInfo) {
          throw new RequestError('判题结果尚未就绪', undefined, 'protocol')
        }
        status.value = result.status
        metadata.value = result.metadata
        finish('terminal')
      }
      error.value = ''
      traceId.value = undefined
    } catch (cause) {
      if (task !== current) return
      error.value = cause instanceof Error ? cause.message : '查询失败'
      traceId.value = cause instanceof RequestError ? cause.detail.traceId : undefined
      if (
        cause instanceof RequestError &&
        (cause.kind === 'network' || cause.status === 429 || cause.status === 503)
      ) {
        const now = performance.now()
        const localDelay = errorBackoff()
        if (cause.status === 429 || cause.status === 503) {
          retryUntil = now + Math.max(localDelay, (cause.detail.retryAfterSeconds ?? 0) * 1000)
        }
        next = Math.max(now + localDelay, retryUntil)
      } else if (cause instanceof RequestError && [401, 403, 404].includes(cause.status ?? 0)) {
        finish('access')
      } else {
        finish('protocol')
      }
    } finally {
      if (task === current) {
        task = undefined
        busy.value = false
        schedule()
      }
    }
  }

  function visibility() {
    hidden.value = document.hidden
    if (hidden.value) {
      clearTimeout(timer)
      clearStatus()
    } else {
      schedule()
    }
  }

  function stop() {
    finish('cancelled')
    clearTimeout(timer)
    clearStatus()
  }

  watch(() => session.generation, stop, { flush: 'sync' })
  onMounted(() => {
    limit = setTimeout(expire, Math.max(0, deadline - performance.now()))
    document.addEventListener('visibilitychange', visibility)
    window.addEventListener('online', schedule)
    visibility()
  })
  onBeforeUnmount(() => {
    stop()
    document.removeEventListener('visibilitychange', visibility)
    window.removeEventListener('online', schedule)
  })
  return {
    status,
    metadata,
    error,
    traceId,
    busy,
    windowExpired: computed(() => stopReason.value === 'window'),
    canRefresh: computed(
      () =>
        !hidden.value &&
        !busy.value &&
        !cooldown.value &&
        (!stopReason.value || stopReason.value === 'window' || stopReason.value === 'protocol'),
    ),
    refresh: () => run(true),
  }
}
