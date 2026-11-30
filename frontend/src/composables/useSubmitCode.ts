import { computed, onBeforeUnmount, ref, watch, type Ref } from 'vue'
import { RequestError } from '../api/client'
import { submitCode } from '../api/judge'
import { invalidateQuestionProgressCache } from '../api/questions'
import { useSessionStore } from '../stores/session'
import type { LanguageCode } from '../utils/languages'

const sourceLimit = 65536
const encoder = new TextEncoder()

export function useSubmitCode(
  questionId: string,
  source: Ref<string>,
  language: Ref<LanguageCode | undefined>,
  contestId?: string,
) {
  const session = useSessionStore()
  const controller = new AbortController()
  const bytes = computed(() => encoder.encode(source.value).length)
  const busy = ref(false)
  const waiting = ref(false)
  const error = ref('')
  const traceId = ref<string>()
  const acceptedId = ref<string>()
  const retry = ref<{ key: string; source: string; language: LanguageCode }>()
  const languageUnavailable = ref(false)
  const canSubmit = computed(
    () =>
      !busy.value &&
      !waiting.value &&
      !acceptedId.value &&
      !!language.value &&
      !!source.value.trim() &&
      bytes.value <= sourceLimit,
  )
  let timer: ReturnType<typeof setTimeout>

  function wait(seconds: number) {
    if (!seconds) return
    const until = performance.now() + seconds * 1000
    waiting.value = true
    function check() {
      const remaining = until - performance.now()
      if (remaining > 0) timer = setTimeout(check, Math.min(remaining, 2147483647))
      else waiting.value = false
    }
    check()
  }

  watch(
    [source, language],
    () => {
      retry.value = undefined
      languageUnavailable.value = false
      acceptedId.value = undefined
      error.value = ''
      traceId.value = undefined
    },
    { flush: 'sync' },
  )
  onBeforeUnmount(() => {
    controller.abort()
    clearTimeout(timer)
  })

  async function submit() {
    if (!canSubmit.value || !language.value) return
    const intent = retry.value ?? {
      key: crypto.randomUUID(),
      source: source.value,
      language: language.value,
    }
    const generation = session.generation
    const current = () => !controller.signal.aborted && session.generation === generation
    busy.value = true
    languageUnavailable.value = false
    error.value = ''
    traceId.value = undefined
    try {
      const args = [
        questionId,
        intent.language,
        intent.source,
        intent.key,
        controller.signal,
      ] as const
      const id = contestId ? await submitCode(...args, contestId) : await submitCode(...args)
      if (!current()) return
      invalidateQuestionProgressCache()
      acceptedId.value = id
      retry.value = undefined
      return id
    } catch (cause) {
      if (!current()) return
      retry.value = undefined
      error.value = cause instanceof Error ? cause.message : '提交失败'
      if (!(cause instanceof RequestError)) return
      traceId.value = cause.detail.traceId
      if (cause.detail.reasonCode === 'LANGUAGE_UNAVAILABLE') {
        languageUnavailable.value = true
        error.value = '该语言已不可用，请重新选择'
      } else if (cause.status === 409) {
        error.value = '提交键冲突，请重新提交'
      } else if (
        cause.kind === 'network' ||
        cause.kind === 'protocol' ||
        cause.status === 503 ||
        cause.status === 429
      ) {
        if (source.value === intent.source && language.value === intent.language)
          retry.value = intent
        wait(cause.detail.retryAfterSeconds ?? (cause.status === 429 ? 1 : 0))
        error.value =
          cause.status === 429
            ? '请求频繁，请稍后重试'
            : '提交结果未知，可重试本次提交或查看提交记录'
      }
    } finally {
      busy.value = false
    }
  }
  return { bytes, busy, error, traceId, acceptedId, retry, canSubmit, languageUnavailable, submit }
}
