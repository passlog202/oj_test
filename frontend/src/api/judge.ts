import { z } from 'zod'
import { core, paginated, RequestError, responseTraceId, unpack } from './client'
import { questionId as questionIdSchema, submitId as submitIdSchema, type SubmitId } from './types'
import { useSessionStore } from '../stores/session'
import validate from './generated/validate-judge-status.mjs'
import type { components, operations } from './generated/oj-core'
import { languages, type LanguageCode } from '../utils/languages'

const languageCode = z.custom<LanguageCode>(
  (value) => typeof value === 'string' && Object.hasOwn(languages, value),
)
const languageDirectory = z
  .array(
    z.object({
      code: languageCode,
      displayName: z.string().min(1),
      toolchainVersion: z.string().min(1),
    }),
  )
  .refine((items) => new Set(items.map(({ code }) => code)).size === items.length)

export async function listLanguages(signal: AbortSignal) {
  const result = await useSessionStore().read(signal, (opts) =>
    core.GET('/api/judge/languages', { ...opts, cache: 'no-store' }),
  )
  return unpack(result, languageDirectory)
}

export type SubmissionFilters = Omit<
  NonNullable<operations['listOwnSubmissions']['parameters']['query']>,
  'current' | 'pageSize'
>

export async function submitCode(
  questionId: string,
  language: LanguageCode,
  code: string,
  key: string,
  signal: AbortSignal,
  contestId?: string,
) {
  if (!questionIdSchema.safeParse(questionId).success) throw new RequestError('题号无效', 400)
  const result = await useSessionStore().read(
    signal,
    (opts) => {
      const body = { questionId, code, language }
      const header = { 'Idempotency-Key': key }
      return contestId
        ? core.POST('/api/contest/{id}/submit', {
            ...opts,
            params: { path: { id: contestId }, header },
            body,
          })
        : core.POST('/api/judge/submit', { ...opts, params: { header }, body })
    },
    15000,
  )
  const { submitId } = unpack(result, z.object({ submitId: submitIdSchema }))
  if (
    result.response.status !== 202 ||
    result.response.headers.get('location') !== '/api/judge/status/' + submitId
  )
    throw new RequestError('提交凭据异常，请核对提交记录', result.response.status, 'protocol', {
      traceId: responseTraceId(result.response),
    })
  return submitId
}
export type JudgeStatus = Required<components['schemas']['Status']> & { submitId: SubmitId }
const submissionIdentity = z.object({ submitId: submitIdSchema })
const statusSchema = z.custom<JudgeStatus>(
  (value) => submissionIdentity.safeParse(value).success && validate(value),
)
const metadata = z.object({
  contestId: questionIdSchema.optional(),
  questionId: questionIdSchema,
  language: languageCode,
  createdAt: z.iso.datetime(),
})
const progressSchema = z.object({
  submitId: submitIdSchema,
  progressCode: z.enum(['QUEUED', 'DISPATCHING', 'SANDBOX_ACCEPTED', 'RESULT_READY']),
})

export type SubmissionProgress = z.infer<typeof progressSchema>

export async function streamSubmissionProgress(
  submitId: string,
  onProgress: (progress: SubmissionProgress) => void,
  signal: AbortSignal,
): Promise<boolean> {
  if (!submitIdSchema.safeParse(submitId).success) throw new RequestError('提交编号无效', 400)
  const session = useSessionStore()
  if (!session.token) throw new RequestError('请先登录', 401)
  const response = await fetch(`/api/judge/progress/${encodeURIComponent(submitId)}/stream`, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${session.token}`,
      Accept: 'text/event-stream',
    },
    cache: 'no-store',
    signal,
  })
  if (!response.ok) {
    throw new RequestError('实时订阅失败', response.status, 'api', {
      traceId: responseTraceId(response),
    })
  }
  if (!response.body) return false
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let ready = false
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })
      const blocks = buffer.split(/\r?\n\r?\n/)
      buffer = blocks.pop() ?? ''
      for (const block of blocks) {
        const dataLines = block
          .split(/\r?\n/)
          .filter((line) => line.startsWith('data:'))
          .map((line) => line.slice(5).trimStart())
        if (dataLines.length === 0) continue
        const parsed = progressSchema.safeParse(JSON.parse(dataLines.join('\n')))
        if (!parsed.success || parsed.data.submitId !== submitId) continue
        onProgress(parsed.data)
        if (parsed.data.progressCode === 'RESULT_READY') {
          ready = true
          return true
        }
      }
    }
    return ready
  } finally {
    await reader.cancel().catch(() => {})
  }
}

export async function querySubmissionProgress(
  submitId: string,
  waitMs: number,
  signal: AbortSignal,
) {
  if (!submitIdSchema.safeParse(submitId).success) throw new RequestError('提交编号无效', 400)
  const result = await useSessionStore().read(
    signal,
    (opts) =>
      core.GET('/api/judge/progress/{id}', {
        ...opts,
        params: { path: { id: submitId }, query: { waitMs } },
        cache: 'no-store',
      }),
    8000,
  )
  return unpack(
    result,
    progressSchema.refine((value) => value.submitId === submitId),
  )
}

export async function querySubmission(submitId: string, detail: boolean, signal: AbortSignal) {
  if (!submitIdSchema.safeParse(submitId).success) throw new RequestError('提交编号无效', 400)
  const result = await useSessionStore().read(
    signal,
    (opts) =>
      core.GET(detail ? '/api/judge/detail/{id}' : '/api/judge/status/{id}', {
        ...opts,
        params: { path: { id: submitId } },
        cache: 'no-store',
      }),
    8000,
  )
  const schema = statusSchema.refine((value) => value.submitId === submitId)
  return { status: unpack(result, schema), metadata: detail ? unpack(result, metadata) : null }
}
async function list(
  path: '/api/judge/list' | '/api/judge/list/all',
  current: number,
  signal: AbortSignal,
  filters: SubmissionFilters,
) {
  const result = await useSessionStore().read(signal, (opts) =>
    core.GET(path, {
      ...opts,
      params: { query: { ...filters, current, pageSize: 20 } },
      cache: 'no-store',
    }),
  )
  return unpack(result, paginated(z.intersection(statusSchema, metadata)))
}

export function listMySubmissions(
  current: number,
  signal: AbortSignal,
  filters: SubmissionFilters = {},
) {
  return list('/api/judge/list', current, signal, filters)
}

export function listAllSubmissions(
  current: number,
  signal: AbortSignal,
  filters: SubmissionFilters = {},
) {
  return list('/api/judge/list/all', current, signal, filters)
}
