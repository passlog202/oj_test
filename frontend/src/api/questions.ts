import { z } from 'zod'
import { core, paginated, RequestError, unpack } from './client'
import { questionId } from './types'
import type { operations } from './generated/oj-core'
import { useSessionStore } from '../stores/session'

export type QuestionFilters = Omit<
  NonNullable<operations['listQuestions']['parameters']['query']>,
  'current' | 'pageSize'
>

const question = z.object({
  id: questionId,
  title: z.string(),
  difficulty: z.union([z.literal(0), z.literal(1), z.literal(2)]),
  tags: z.array(z.string()),
  submitNum: z.number().int().nonnegative().default(0),
  acceptedNum: z.number().int().nonnegative().default(0),
})

export const difficultyOptions = [
  { value: 0, label: '简单' },
  { value: 1, label: '中等' },
  { value: 2, label: '困难' },
] as const

export type QuestionListItem = {
  questionId: string
  title: string
  difficulty: 0 | 1 | 2
  detail: '简单' | '中等' | '困难'
  tags: string[]
  submitNum: number
  acceptedNum: number
}

function mapQuestionRecord(q: z.output<typeof question>): QuestionListItem {
  return {
    questionId: q.id,
    title: q.title,
    difficulty: q.difficulty,
    detail: difficultyOptions[q.difficulty].label,
    tags: q.tags,
    submitNum: q.submitNum,
    acceptedNum: q.acceptedNum,
  }
}

export async function getQuestion(value: string, signal: AbortSignal) {
  const parsed = questionId.safeParse(value)
  if (!parsed.success) throw new RequestError('题号无效', 400)
  const requested = parsed.data
  const result = await useSessionStore().read(signal, (opts) =>
    core.GET('/api/question/{id}', { ...opts, params: { path: { id: requested } } }),
  )
  return unpack(
    result,
    question
      .extend({
        id: questionId.refine((actual) => actual === requested),
        content: z.string().min(1),
        timeLimitMs: z.number().int().positive(),
        memoryLimitKiB: z.number().int().positive(),
      })
      .transform(({ id, ...fields }) => ({ questionId: id, ...fields })),
  )
}

export async function listQuestions(
  current: number,
  signal: AbortSignal,
  filters: QuestionFilters = {},
  pageSize = 20,
) {
  const safePageSize = Math.max(1, Math.min(100, pageSize))
  const data = unpack(
    await useSessionStore().read(signal, (opts) =>
      core.GET('/api/question/list', {
        ...opts,
        params: { query: { ...filters, current, pageSize: safePageSize } },
      }),
    ),
    paginated(question),
  )
  return {
    ...data,
    records: data.records.map(mapQuestionRecord),
  }
}

const catalogCache = new Map<string, { expiresAt: number; records: QuestionListItem[] }>()

export async function listAllMatchingQuestions(
  signal: AbortSignal,
  filters: QuestionFilters = {},
): Promise<QuestionListItem[]> {
  const session = useSessionStore()
  const key = JSON.stringify({
    token: session.token ?? '',
    title: filters.title ?? '',
    tag: filters.tag ?? '',
    difficulty: filters.difficulty ?? null,
  })
  const cached = catalogCache.get(key)
  if (cached && cached.expiresAt > Date.now()) {
    return cached.records
  }

  const first = await listQuestions(1, signal, filters, 100)
  const all = [...first.records]
  const totalPages = Math.min(10, Math.ceil(first.total / 100))
  if (totalPages > 1) {
    const restPages = await Promise.all(
      Array.from({ length: totalPages - 1 }, (_, i) => listQuestions(i + 2, signal, filters, 100)),
    )
    for (const page of restPages) {
      all.push(...page.records)
    }
  }

  catalogCache.set(key, { expiresAt: Date.now() + 60_000, records: all })
  return all
}

const submissionStatusRecord = z.object({
  questionId,
  status: z.string(),
})

export interface UserQuestionProgress {
  solvedIds: Set<string>
  attemptedIds: Set<string>
}

let progressCache: {
  token: string
  expiresAt: number
  value: UserQuestionProgress
} | null = null

export function invalidateQuestionProgressCache() {
  progressCache = null
}

export async function listUserQuestionProgress(signal: AbortSignal): Promise<UserQuestionProgress> {
  const token = useSessionStore().token
  if (!token) return { solvedIds: new Set(), attemptedIds: new Set() }
  if (progressCache && progressCache.token === token && progressCache.expiresAt > Date.now()) {
    return {
      solvedIds: new Set(progressCache.value.solvedIds),
      attemptedIds: new Set(progressCache.value.attemptedIds),
    }
  }
  try {
    const fetchPage = async (current: number) => {
      const result = await core.GET('/api/judge/list', {
        headers: { Authorization: 'Bearer ' + token },
        signal,
        parseAs: 'text',
        params: { query: { current, pageSize: 100 } },
        cache: 'no-store',
      })
      return unpack(result, paginated(submissionStatusRecord))
    }

    const first = await fetchPage(1)
    const rows = [...first.records]
    const extraPages = Math.min(6, Math.ceil(first.total / 100))
    if (extraPages > 1) {
      const pages = await Promise.all(
        Array.from({ length: extraPages - 1 }, (_, index) => fetchPage(index + 2)),
      )
      for (const page of pages) rows.push(...page.records)
    }

    const solvedIds = new Set<string>()
    const touchedIds = new Set<string>()
    for (const item of rows) {
      touchedIds.add(item.questionId)
      if (item.status === 'ACCEPTED') solvedIds.add(item.questionId)
    }
    const attemptedIds = new Set<string>()
    for (const id of touchedIds) {
      if (!solvedIds.has(id)) attemptedIds.add(id)
    }

    const value = { solvedIds, attemptedIds }
    progressCache = { token, expiresAt: Date.now() + 5 * 60_000, value }
    return {
      solvedIds: new Set(solvedIds),
      attemptedIds: new Set(attemptedIds),
    }
  } catch {
    return { solvedIds: new Set(), attemptedIds: new Set() }
  }
}

export async function listSolvedQuestionIds(signal: AbortSignal): Promise<Set<string>> {
  const { solvedIds } = await listUserQuestionProgress(signal)
  return solvedIds
}
