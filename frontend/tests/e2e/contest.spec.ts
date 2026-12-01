import { expect, test } from '@playwright/test'
import { fillLogin, mockLogin, success } from './session'

const contestId = '501'
const questionId = '1001'
const submitId = '9001'

test('administrator creates draft, publishes contest, inspects frozen vs full leaderboard, and unfreezes', async ({
  page,
}) => {
  await mockLogin(page, 'admin')

  let state: 'DRAFT' | 'FROZEN' | 'ENDED' | 'UNFROZEN' = 'DRAFT'
  let version = 1

  const summary = () => ({
    id: contestId,
    title: '周赛 #42',
    state,
    version,
    startTime: '2026-12-01T10:00:00Z',
    freezeTime: '2026-12-01T11:30:00Z',
    endTime: '2026-12-01T12:00:00Z',
    unfreezeTime: null,
  })

  await page.route('**/api/contest/list?*', (route) =>
    route.fulfill({
      json: success({ records: [summary()], total: 1, current: 1, pageSize: 20 }),
    }),
  )

  await page.route('**/api/contest', async (route) => {
    if (route.request().method() === 'POST') {
      const body = route.request().postDataJSON() as { title: string; questionIds: string[] }
      expect(body.title).toBe('周赛 #42')
      expect(body.questionIds).toEqual([questionId])
      await route.fulfill({
        status: 201,
        headers: { Location: `/api/contest/${contestId}` },
        json: success(summary()),
      })
      return
    }
    await route.fallback()
  })

  await page.route(`**/api/contest/${contestId}`, (route) =>
    route.fulfill({
      json: success({
        contest: summary(),
        serverTime: '2026-12-01T11:40:00Z',
        description: '算法周赛说明',
        joined: false,
        problems: [{ questionId, displayOrder: 1, title: '两数之和' }],
      }),
    }),
  )

  await page.route(`**/api/contest/${contestId}/publish`, async (route) => {
    expect(route.request().postDataJSON()).toEqual({ expectedVersion: 1 })
    state = 'FROZEN'
    version = 2
    await route.fulfill({ json: success(summary()) })
  })

  await page.route(`**/api/contest/${contestId}/leaderboard?*`, (route) =>
    route.fulfill({
      json: success({
        state,
        serverTime: '2026-12-01T11:40:00Z',
        masked: state === 'FROZEN' || state === 'ENDED',
        total: 1,
        current: 1,
        pageSize: 20,
        records: [
          {
            rank: 1,
            userId: '10',
            solvedCount: state === 'UNFROZEN' ? 1 : 0,
            totalPenaltyMinutes: state === 'UNFROZEN' ? 45 : 0,
            problems: [
              {
                questionId,
                state: state === 'UNFROZEN' ? 'SOLVED' : 'PENDING_FROZEN',
                wrongAttempts: 0,
                penaltyMinutes: state === 'UNFROZEN' ? 45 : null,
                frozenAttempts: state === 'UNFROZEN' ? 0 : 2,
              },
            ],
          },
        ],
      }),
    }),
  )

  await page.route(`**/api/contest/${contestId}/leaderboard/admin?*`, (route) =>
    route.fulfill({
      json: success({
        state,
        serverTime: '2026-12-01T11:40:00Z',
        masked: false,
        total: 1,
        current: 1,
        pageSize: 20,
        records: [
          {
            rank: 1,
            userId: '10',
            solvedCount: 1,
            totalPenaltyMinutes: 45,
            problems: [
              {
                questionId,
                state: 'SOLVED',
                wrongAttempts: 0,
                penaltyMinutes: 45,
                frozenAttempts: 0,
              },
            ],
          },
        ],
      }),
    }),
  )

  await page.route(`**/api/contest/${contestId}/unfreeze`, async (route) => {
    state = 'UNFROZEN'
    version = 3
    await route.fulfill({ json: success(summary()) })
  })

  await page.goto('/admin/contests/new')
  await fillLogin(page)
  await page.getByLabel('竞赛名称').fill('周赛 #42')
  await page.getByLabel('开始时间').fill('2026-12-01T10:00:00')
  await page.getByLabel('结束时间').fill('2026-12-01T12:00:00')
  await page.getByLabel('封榜时间（可选）').fill('2026-12-01T11:30:00')
  await page.getByLabel('题目 ID').fill(questionId)
  await page.getByRole('button', { name: '保存草稿' }).click()

  await expect(page).toHaveURL(`/contests/${contestId}`)
  await expect(page.getByText('草稿', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: '发布竞赛' }).click()

  await expect(page.getByText('封榜中', { exact: true })).toBeVisible()
  await expect(page.getByText('待定 2')).toBeVisible()

  await page.getByRole('switch', { name: '查看管理员全量榜' }).click()
  await expect(page.getByText('45 分钟')).toBeVisible()

  await page.getByRole('switch', { name: '查看管理员全量榜' }).click()
  state = 'ENDED'
  await page.getByRole('button', { name: '刷新' }).click()
  await expect(page.getByRole('button', { name: '解榜' })).toBeVisible()
  await page.getByRole('button', { name: '解榜' }).click()
  await page.getByRole('button', { name: '确认' }).click()
  await expect(page.getByText('已解榜', { exact: true })).toBeVisible()
  await expect(page.getByText('45 分钟')).toBeVisible()
})

test('contestant joins running contest and submits problem solution', async ({ page }) => {
  await mockLogin(page, 'user')
  let joined = false

  await page.route(`**/api/contest/${contestId}`, (route) =>
    route.fulfill({
      json: success({
        contest: {
          id: contestId,
          title: '算法公开赛',
          state: 'RUNNING',
          version: 2,
          startTime: '2026-11-29T07:00:00Z',
          freezeTime: '2026-11-29T08:30:00Z',
          endTime: '2026-11-29T09:00:00Z',
          unfreezeTime: null,
        },
        serverTime: '2026-11-29T07:30:00Z',
        description: '',
        joined,
        problems: [{ questionId, displayOrder: 1, title: '[ABC300 - A] 求和挑战' }],
      }),
    }),
  )

  await page.route(`**/api/contest/${contestId}/leaderboard?*`, (route) =>
    route.fulfill({
      json: success({
        state: 'RUNNING',
        serverTime: '2026-11-29T07:30:00Z',
        masked: false,
        total: 0,
        current: 1,
        pageSize: 20,
        records: [],
      }),
    }),
  )

  await page.route(`**/api/contest/${contestId}/join`, async (route) => {
    joined = true
    await route.fulfill({ json: success({ joined: true }) })
  })

  await page.route(`**/api/contest/${contestId}/questions/${questionId}`, (route) =>
    route.fulfill({
      json: success({
        questionId,
        revisionId: '2001',
        title: '[ABC300 - A] 求和挑战',
        content: '> 来源：AtCoder\n\n给定两个整数 $A, B$，输出 $A+B$。',
        timeLimitMs: 2000,
        memoryLimitKiB: 131072,
      }),
    }),
  )

  await page.route('**/api/judge/languages', (route) =>
    route.fulfill({
      json: success([{ code: 'python', displayName: 'Python 3', toolchainVersion: '3.12' }]),
    }),
  )

  await page.route(`**/api/contest/${contestId}/submit`, async (route) => {
    expect(route.request().headers()['idempotency-key']).toBeTruthy()
    expect(route.request().postDataJSON()).toEqual({
      questionId,
      code: 'print(sum(map(int, input().split())))',
      language: 'python',
    })
    await route.fulfill({
      status: 202,
      headers: { Location: `/api/judge/status/${submitId}` },
      json: success({ submitId }),
    })
  })

  const accepted = {
    submitId,
    status: 'ACCEPTED' as const,
    judgeInfo: {
      reasonCode: 'ACCEPTED',
      message: '通过',
      passedCount: 2,
      totalCount: 2,
      time: 8,
      memory: 16384,
    },
  }
  await page.route(`**/api/judge/progress/${submitId}?*`, (route) =>
    route.fulfill({ json: success({ submitId, progressCode: 'RESULT_READY' }) }),
  )
  await page.route(`**/api/judge/detail/${submitId}`, (route) =>
    route.fulfill({
      json: success({
        ...accepted,
        contestId,
        questionId,
        language: 'python',
        createdAt: '2026-11-29T07:31:00Z',
      }),
    }),
  )

  await page.goto(`/contests/${contestId}`)
  await fillLogin(page)
  await page.getByRole('button', { name: '报名参赛' }).click()
  await expect(page.getByText('已报名')).toBeVisible()

  await page.getByRole('link', { name: '[ABC300 - A] 求和挑战' }).click()
  await expect(page).toHaveURL(`/contests/${contestId}/questions/${questionId}`)
  await expect(page.getByText('时间限制 2 s')).toBeVisible()
  await expect(page.getByText('内存限制 128 MiB')).toBeVisible()

  await page.getByRole('button', { name: '启用增强编辑器' }).click()
  const editor = page.locator('.monaco-editor')
  await expect(editor).toBeVisible()
  await editor.locator('.view-lines').click()
  await page.keyboard.insertText('print(sum(map(int, input().split())))')

  await page.getByRole('button', { name: '提交代码' }).click()
  await expect(page).toHaveURL(`/submissions/${submitId}`)
  await expect(page.getByText('通过', { exact: true }).first()).toBeVisible()
})
