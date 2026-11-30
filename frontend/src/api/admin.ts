import { z } from 'zod'
import { admin, paginated, RequestError, unpack } from './client'
import { questionId, revisionId } from './types'
import type { components } from './generated/oj-question-admin'
import { useSessionStore } from '../stores/session'

type Schemas = components['schemas']
export type QuestionFields = Schemas['QuestionFields']
export type DraftCase = Schemas['DraftCase']
export type CaseFields = Omit<Schemas['ReplaceQuestionCasesRequest'], 'expectedDraftVersion'>

const draftVersion = z.number().int().min(1).max(2147483647)
const publicationVersion = z.number().int().min(0).max(4294967295)
const count = z.number().int().min(0).max(16)
export const publicationLabels = { DRAFT: '草稿', PUBLISHED: '已发布', OFFLINE: '已下架' }

const utf8 = new TextEncoder()
const caseText = z.string().refine((value) => utf8.encode(value).length <= 65536)
const cases = z.array(z.object({ input: caseText, expectedOutput: caseText })).max(16)
const timeLimit = z.number().int().min(1).max(3000)
const memoryLimit = z.number().int().min(65536).max(262144)
const metadata = z.object({
  questionId,
  draftVersion,
  publicationVersion,
  publicationStatus: z.enum(['DRAFT', 'PUBLISHED', 'OFFLINE']),
  publishedRevisionId: revisionId.nullable(),
})
const fields = z.object({
  title: z
    .string()
    .regex(/\S/)
    .refine((title) => Array.from(title).length <= 512),
  content: z
    .string()
    .regex(/\S/)
    .refine((content) => utf8.encode(content).length <= 262144),
  tags: z
    .array(
      z
        .string()
        .min(1)
        .refine((tag) => Array.from(tag).length <= 32),
    )
    .max(20)
    .refine((tags) => new Set(tags).size === tags.length),
  difficulty: z.union([z.literal(0), z.literal(1), z.literal(2)]),
})
const caseFields = z.object({
  timeLimitMs: timeLimit,
  memoryLimitKiB: memoryLimit,
  cases: cases.refine((value) => value.length > 0),
})
const draft = metadata.extend({
  ...fields.shape,
  caseCount: count,
  timeLimitMs: timeLimit.nullable(),
  memoryLimitKiB: memoryLimit.nullable(),
  cases,
})

export type QuestionDraft = z.output<typeof draft>

export async function listDrafts(current: number, signal: AbortSignal) {
  return unpack(
    await useSessionStore().read(signal, (opts) =>
      admin.GET('/api/question/admin/list', {
        ...opts,
        cache: 'no-store',
        params: { query: { current, pageSize: 20 } },
      }),
    ),
    paginated(metadata.extend({ title: z.string() })),
  )
}

function validated<T>(schema: z.ZodType<T>, input: unknown, message: string): T {
  const result = schema.safeParse(input)
  if (!result.success) throw new RequestError(message, 400)
  return result.data
}

export async function getDraft(value: string, signal: AbortSignal) {
  const requested = validated(questionId, value, '题号无效')
  return unpack(
    await useSessionStore().read(signal, (opts) =>
      admin.GET('/api/question/admin/{id}/draft', {
        ...opts,
        cache: 'no-store',
        params: { path: { id: requested }, query: { includeCases: true } },
      }),
    ),
    draft.refine(
      (data) =>
        data.questionId === requested &&
        data.cases.length === data.caseCount &&
        (data.caseCount === 0
          ? data.timeLimitMs === null && data.memoryLimitKiB === null
          : data.timeLimitMs !== null && data.memoryLimitKiB !== null) &&
        (data.publicationStatus === 'DRAFT') === (data.publishedRevisionId === null),
    ),
  )
}

export async function createDraft(input: QuestionFields, signal: AbortSignal) {
  const body = validated(fields, input, '请检查标题、题面和标签的内容及长度')
  const result = await useSessionStore().read(signal, (opts) =>
    admin.POST('/api/question', { ...opts, body }),
  )
  return unpack(
    result,
    metadata
      .extend({
        draftVersion: z.literal(1),
        publicationVersion: z.literal(0),
        publicationStatus: z.literal('DRAFT'),
        publishedRevisionId: z.null(),
      })
      .refine(
        ({ questionId }) =>
          result.response.status === 201 &&
          result.response.headers.get('Location') === `/api/question/admin/${questionId}/draft`,
      ),
  )
}

export async function replaceDraft(
  current: QuestionDraft,
  input: QuestionFields,
  signal: AbortSignal,
) {
  const body = validated(fields, input, '请检查标题、题面和标签的内容及长度')
  return unpack(
    await useSessionStore().read(signal, (opts) =>
      admin.PUT('/api/question/{id}/draft', {
        ...opts,
        params: { path: { id: current.questionId } },
        body: { ...body, expectedDraftVersion: current.draftVersion },
      }),
    ),
    z.object({ draftVersion: draftVersion.refine((value) => value === current.draftVersion + 1) }),
  )
}

export async function replaceCases(current: QuestionDraft, input: CaseFields, signal: AbortSignal) {
  const body = validated(caseFields, input, '请检查用例数量、UTF-8 字节数及运行限制')
  return unpack(
    await useSessionStore().read(signal, (opts) =>
      admin.PUT('/api/question/{id}/draft/cases', {
        ...opts,
        params: { path: { id: current.questionId } },
        body: { ...body, expectedDraftVersion: current.draftVersion },
      }),
    ),
    z.object({
      draftVersion: draftVersion.refine((value) => value === current.draftVersion + 1),
      caseCount: z.literal(body.cases.length),
    }),
  )
}

export async function publishDraft(current: QuestionDraft, signal: AbortSignal) {
  return unpack(
    await useSessionStore().read(signal, (opts) =>
      admin.POST('/api/question/{id}/publish', {
        ...opts,
        params: { path: { id: current.questionId } },
        body: {
          expectedDraftVersion: current.draftVersion,
          expectedPublicationVersion: current.publicationVersion,
        },
      }),
    ),
    metadata.extend({
      questionId: z.literal(current.questionId),
      publicationStatus: z.literal('PUBLISHED'),
      publishedRevisionId: revisionId,
    }),
  )
}

export async function offlineQuestion(current: QuestionDraft, signal: AbortSignal) {
  return unpack(
    await useSessionStore().read(signal, (opts) =>
      admin.POST('/api/question/{id}/offline', {
        ...opts,
        params: { path: { id: current.questionId } },
        body: { expectedPublicationVersion: current.publicationVersion },
      }),
    ),
    metadata.extend({
      questionId: z.literal(current.questionId),
      publicationStatus: z.literal('OFFLINE'),
      publishedRevisionId: revisionId,
    }),
  )
}
