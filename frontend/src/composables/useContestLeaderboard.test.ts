import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { effectScope, ref } from 'vue'
import { RequestError } from '../api/client'
import { contestError, getContestLeaderboard, type ContestLeaderboard } from '../api/contests'
import { useContestLeaderboard } from './useContestLeaderboard'

const hooks = vi.hoisted(() => {
  vi.stubGlobal('location', new URL('http://localhost'))
  return { unmount: () => {} }
})

vi.mock('vue', async (importOriginal) => ({
  ...(await importOriginal<typeof import('vue')>()),
  onBeforeUnmount: (cb: () => void) => {
    hooks.unmount = cb
  },
}))

vi.mock('../api/contests', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../api/contests')>()
  return {
    ...actual,
    getContestLeaderboard: vi.fn(),
  }
})

const fetchBoard = vi.mocked(getContestLeaderboard)

const sampleBoard: ContestLeaderboard = {
  state: 'FROZEN',
  serverTime: '2026-11-29T08:00:00Z',
  masked: true,
  total: 1,
  current: 1,
  pageSize: 20,
  records: [
    {
      rank: 1,
      userId: '10',
      solvedCount: 1,
      totalPenaltyMinutes: 15,
      problems: [
        {
          questionId: '1001',
          state: 'PENDING_FROZEN',
          wrongAttempts: 0,
          penaltyMinutes: null,
          frozenAttempts: 2,
        },
      ],
    },
  ],
}

describe('useContestLeaderboard', () => {
  let scope: ReturnType<typeof effectScope>

  beforeEach(() => {
    vi.useFakeTimers()
    fetchBoard.mockReset()
    scope = effectScope()
  })

  afterEach(() => {
    hooks.unmount()
    scope.stop()
    vi.useRealTimers()
  })

  it('stays idle while disabled and polls every 3s once enabled', async () => {
    fetchBoard.mockResolvedValue(sampleBoard)
    const enabled = ref(false)
    const admin = ref(false)

    const state = scope.run(() => useContestLeaderboard('50', enabled, admin))!
    expect(fetchBoard).not.toHaveBeenCalled()

    enabled.value = true
    await vi.advanceTimersByTimeAsync(0)
    expect(fetchBoard).toHaveBeenCalledTimes(1)
    expect(fetchBoard).toHaveBeenLastCalledWith('50', 1, false, expect.any(AbortSignal))
    expect(state.board.value?.masked).toBe(true)

    await vi.advanceTimersByTimeAsync(3000)
    expect(fetchBoard).toHaveBeenCalledTimes(2)

    admin.value = true
    await vi.advanceTimersByTimeAsync(0)
    expect(fetchBoard).toHaveBeenLastCalledWith('50', 1, true, expect.any(AbortSignal))

    hooks.unmount()
    await vi.advanceTimersByTimeAsync(6000)
    expect(fetchBoard).toHaveBeenCalledTimes(3)
  })

  it('clamps out-of-bounds page to lastPage and formats domain errors', async () => {
    fetchBoard
      .mockResolvedValueOnce({ ...sampleBoard, total: 15, pageSize: 20, current: 1 })
      .mockResolvedValueOnce({ ...sampleBoard, total: 15, pageSize: 20, current: 2 })
      .mockResolvedValueOnce({ ...sampleBoard, total: 15, pageSize: 20, current: 1 })
      .mockRejectedValueOnce(
        new RequestError('conflict', 409, 'api', { reasonCode: 'CONTEST_NOT_READY_TO_UNFREEZE' }),
      )

    const enabled = ref(true)
    const admin = ref(false)
    const state = scope.run(() => useContestLeaderboard('50', enabled, admin))!
    await vi.advanceTimersByTimeAsync(0)

    state.page.value = 3
    await vi.advanceTimersByTimeAsync(0)
    expect(state.page.value).toBe(1)
    expect(state.board.value?.total).toBe(15)

    await state.refresh()
    expect(state.error.value).toBe('封榜竞赛结束后才可以解榜')
    expect(contestError(new Error('network'))).toBe('请求失败，请重试')
  })
})
