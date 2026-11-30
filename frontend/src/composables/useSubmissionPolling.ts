import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { RequestError } from '../api/client'
import { querySubmission, type JudgeStatus } from '../api/judge'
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
  let next = accepted === undefined ? performance.now() : accepted + 1000
  let retryUntil = 0
  let attempt = 0
  let initialDetail = accepted === undefined
  let metadataAttempted = false
  let task: { controller: AbortController; manual: boolean } | undefined
  let metadataTask: AbortController | undefined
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

  async function readMetadata(retry = false) {
    if (
      !status.value ||
      metadata.value ||
      metadataTask ||
      (metadataAttempted && !retry) ||
      hidden.value ||
      stopReason.value === 'cancelled' ||
      stopReason.value === 'access'
    )
      return
    metadataAttempted = true
    const controller = new AbortController()
    metadataTask = controller
    try {
      const result = await query(id, true, controller.signal)
      if (metadataTask === controller && result.status.submitId === id)
        metadata.value = result.metadata
    } catch {
      // State polling remains authoritative when metadata is temporarily unavailable.
    } finally {
      if (metadataTask === controller) metadataTask = undefined
    }
  }

  function backoff() {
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
    const detail = initialDetail && !manual
    try {
      const result = await query(id, detail, current.controller.signal)
      if (task !== current) return
      if (result.status.submitId !== id)
        throw new RequestError('提交编号不匹配', undefined, 'protocol')
      initialDetail = false
      status.value = result.status
      if (result.metadata) metadata.value = result.metadata
      error.value = ''
      traceId.value = undefined
      const terminal = result.status.status !== 'PENDING' && result.status.status !== 'JUDGING'
      if (terminal) finish('terminal')
      else if (!manual) next = performance.now() + backoff()
      if (!detail && (!manual || terminal)) void readMetadata(manual)
    } catch (cause) {
      if (task !== current) return
      initialDetail = false
      error.value = cause instanceof Error ? cause.message : '查询失败'
      traceId.value = cause instanceof RequestError ? cause.detail.traceId : undefined
      if (
        cause instanceof RequestError &&
        (cause.kind === 'network' || cause.status === 429 || cause.status === 503)
      ) {
        const now = performance.now()
        const localDelay = backoff()
        if (cause.status === 429 || cause.status === 503) {
          retryUntil = now + Math.max(localDelay, (cause.detail.retryAfterSeconds ?? 0) * 1000)
        }
        next = Math.max(now + localDelay, retryUntil)
      } else if (cause instanceof RequestError && [401, 403, 404].includes(cause.status ?? 0)) {
        finish('access')
        metadataTask?.abort()
        metadataTask = undefined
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

  function cancelMetadata() {
    if (!metadataTask) return
    metadataTask.abort()
    metadataTask = undefined
    metadataAttempted = false
  }

  function visibility() {
    hidden.value = document.hidden
    if (hidden.value) {
      clearTimeout(timer)
      clearStatus()
      cancelMetadata()
    } else {
      schedule()
      void readMetadata()
    }
  }

  function stop() {
    finish('cancelled')
    clearTimeout(timer)
    clearStatus()
    cancelMetadata()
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
