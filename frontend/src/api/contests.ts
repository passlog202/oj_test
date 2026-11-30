import { z } from 'zod'
import { useSessionStore } from '../stores/session'
import { core, paginated, RequestError, unpack } from './client'
import type { components } from './generated/oj-core'
import { id } from './types'

const state = z.enum(['DRAFT', 'UPCOMING', 'RUNNING', 'FROZEN', 'ENDED', 'UNFROZEN'])
const timestamp = z.iso.datetime()
const summary = z.object({
  id,
  title: z.string(),
  state,
  version: z.number().int().positive(),
  startTime: timestamp,
  endTime: timestamp,
  freezeTime: timestamp.nullable(),
  unfreezeTime: timestamp.nullable(),
})
const detail = z.object({
  contest: summary,
  serverTime: timestamp,
  description: z.string(),
  joined: z.boolean(),
  problems: z.array(
    z.object({
      questionId: id,
      displayOrder: z.number().int().min(1).max(20),
      title: z.string().nullable(),
    }),
  ),
})
const statement = z.object({
  questionId: id,
  revisionId: id,
  title: z.string(),
  content: z.string(),
  timeLimitMs: z.number().int().positive(),
  memoryLimitKiB: z.number().int().positive(),
})
const nonnegative = z.number().int().nonnegative()
const rank = z.object({
  rank: z.number().int().positive(),
  userId: id,
  solvedCount: nonnegative,
  totalPenaltyMinutes: nonnegative,
  problems: z.array(
    z.object({
      questionId: id,
      state: z.enum(['UNSOLVED', 'SOLVED', 'PENDING_FROZEN']),
      wrongAttempts: nonnegative,
      penaltyMinutes: nonnegative.nullable(),
      frozenAttempts: nonnegative,
    }),
  ),
})
const leaderboard = paginated(rank).extend({
  state,
  serverTime: timestamp,
  masked: z.boolean(),
})

export type ContestSummary = z.infer<typeof summary>
export type ContestDetail = z.infer<typeof detail>
export type ContestStatement = z.infer<typeof statement>
export type ContestLeaderboard = z.infer<typeof leaderboard>
export type ContestCreate = components['schemas']['ContestCreate']

export async function listContests(current: number, includeDrafts: boolean, signal: AbortSignal) {
  const result = await useSessionStore().read(signal, (opts) =>
    core.GET('/api/contest/list', { ...opts, params: { query: { current, includeDrafts } } }),
  )
  return unpack(result, paginated(summary))
}

export async function getContest(id: string, signal: AbortSignal) {
  const result = await useSessionStore().read(signal, (opts) =>
    core.GET('/api/contest/{id}', { ...opts, params: { path: { id } } }),
  )
  return unpack(
    result,
    detail.refine((value) => value.contest.id === id),
  )
}

export async function getContestStatement(id: string, questionId: string, signal: AbortSignal) {
  const result = await useSessionStore().read(signal, (opts) =>
    core.GET('/api/contest/{id}/questions/{questionId}', {
      ...opts,
      params: { path: { id, questionId } },
    }),
  )
  return unpack(
    result,
    statement.refine((value) => value.questionId === questionId),
  )
}

export async function getContestLeaderboard(
  id: string,
  current: number,
  admin: boolean,
  signal: AbortSignal,
) {
  const path = admin ? '/api/contest/{id}/leaderboard/admin' : '/api/contest/{id}/leaderboard'
  const result = await useSessionStore().read(signal, (opts) =>
    core.GET(path, { ...opts, params: { path: { id }, query: { current } }, cache: 'no-store' }),
  )
  return unpack(result, leaderboard)
}

export async function createContest(body: ContestCreate, signal: AbortSignal) {
  return unpack(
    await useSessionStore().read(signal, (opts) => core.POST('/api/contest', { ...opts, body })),
    summary,
  )
}

export async function publishContest(id: string, expectedVersion: number, signal: AbortSignal) {
  return unpack(
    await useSessionStore().read(signal, (opts) =>
      core.POST('/api/contest/{id}/publish', {
        ...opts,
        params: { path: { id } },
        body: { expectedVersion },
      }),
    ),
    summary,
  )
}

export async function joinContest(id: string, signal: AbortSignal) {
  return unpack(
    await useSessionStore().read(signal, (opts) =>
      core.POST('/api/contest/{id}/join', { ...opts, params: { path: { id } } }),
    ),
    z.object({ joined: z.literal(true) }),
  )
}

export async function unfreezeContest(id: string, signal: AbortSignal) {
  return unpack(
    await useSessionStore().read(signal, (opts) =>
      core.POST('/api/contest/{id}/unfreeze', { ...opts, params: { path: { id } } }),
    ),
    summary,
  )
}

export const contestStateLabels: Record<ContestSummary['state'], string> = {
  DRAFT: '草稿',
  UPCOMING: '未开始',
  RUNNING: '进行中',
  FROZEN: '封榜中',
  ENDED: '已结束',
  UNFROZEN: '已解榜',
}

export function contestError(cause: unknown) {
  if (!(cause instanceof RequestError)) return '请求失败，请重试'
  const reasons: Record<string, string> = {
    CONTEST_NOT_PUBLISHABLE: '竞赛已发布、已到开赛时间，或版本已变化',
    CONTEST_START_IN_PAST: '请选择未来的开赛时间',
    CONTEST_NOT_READY_TO_UNFREEZE: '封榜竞赛结束后才可以解榜',
    CONTEST_ENDED: '竞赛已结束',
    CONTEST_NOT_STARTED: '竞赛尚未开始',
    CONTEST_NOT_JOINED: '请先报名参赛',
  }
  return reasons[cause.detail.reasonCode ?? ''] ?? cause.message
}
