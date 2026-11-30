import { expect, test } from '@playwright/test'
import { fillLogin, mockLogin, success } from './session'

const q1 = {
  id: '1001',
  title: '[ABC301 - A] 贪心入门',
  tags: ['AtCoder', 'ABC', '贪心'],
  difficulty: 0,
  submitNum: 10,
  acceptedNum: 8,
}

const q2 = {
  id: '1002',
  title: '[ARC150 - B] 动态规划进阶',
  tags: ['AtCoder', 'ARC', 'DP'],
  difficulty: 2,
  submitNum: 20,
  acceptedNum: 5,
}

const q1Detail = {
  ...q1,
  content: [
    '- 原题链接：https://atcoder.jp/contests/abc301/tasks/abc301_a',
    '',
    '给定长度为 $N$ 的字符串，判断胜者。',
    '',
    '### 样例输入 1',
    '```text',
    '5',
    'TTAAT',
    '```',
    '',
    '### 样例输出 1',
    '```text',
    'T',
    '```',
  ].join('\n'),
  timeLimitMs: 2000,
  memoryLimitKiB: 262144,
}

const q2Detail = {
  ...q2,
  content: '求最小代价。\n\n### 样例输入 1\n```\n3 10\n```\n### 样例输出 1\n```\n2\n```',
  timeLimitMs: 1500,
  memoryLimitKiB: 262144,
}

test('question list supports keyboard shortcuts, #id & tag: search, 3-state progress filter, and mobile drawer', async ({
  page,
}) => {
  await mockLogin(page, 'user')

  await page.route('**/api/question/list?*', (route) => {
    const params = new URL(route.request().url()).searchParams
    const tag = params.get('tag') ?? ''
    const all = [q1, q2].filter((item) => !tag || item.tags.includes(tag))
    return route.fulfill({
      json: success({ records: all, total: all.length, current: 1, pageSize: 20 }),
    })
  })

  await page.route('**/api/judge/list?*', (route) =>
    route.fulfill({
      json: success({
        records: [
          {
            submitId: '701',
            questionId: '1001',
            status: 'ACCEPTED',
            language: 'python',
            judgeInfo: {
              reasonCode: 'ACCEPTED',
              message: '通过',
              passedCount: 1,
              totalCount: 1,
              time: 5,
              memory: 4096,
            },
            createdAt: '2026-11-29T06:00:00Z',
          },
          {
            submitId: '702',
            questionId: '1002',
            status: 'WRONG_ANSWER',
            language: 'python',
            judgeInfo: {
              reasonCode: 'WRONG_ANSWER',
              message: '答案错误',
              passedCount: 0,
              totalCount: 2,
              time: 6,
              memory: 4096,
            },
            createdAt: '2026-11-29T06:05:00Z',
          },
        ],
        total: 2,
        current: 1,
        pageSize: 20,
      }),
    }),
  )

  await page.goto('/questions')
  await fillLogin(page)

  await expect(page.getByText('贪心入门').first()).toBeVisible()
  await expect(page.getByText('动态规划进阶').first()).toBeVisible()
  await expect(page.getByRole('img', { name: '已通过' })).toBeVisible()
  await expect(page.getByRole('img', { name: '尝试过' })).toBeVisible()

  await page.keyboard.press('/')
  const searchInput = page.locator('#filter-title')
  await expect(searchInput).toBeFocused()
  await searchInput.fill('#1002')
  await searchInput.press('Enter')
  await expect(page.getByRole('link', { name: '[ARC150 - B] 动态规划进阶' })).toBeVisible()
  await expect(page.getByRole('link', { name: '[ABC301 - A] 贪心入门' })).toHaveCount(0)

  await searchInput.focus()
  await page.keyboard.press('Escape')
  await expect(searchInput).toHaveValue('')

  await searchInput.fill('tag:贪心')
  await searchInput.press('Enter')
  await expect(page).toHaveURL(/tag=%E8%B4%AA%E5%BF%83/)
  await expect(page.getByText('贪心入门').first()).toBeVisible()

  await page.getByRole('button', { name: '重置' }).click()
  await page.locator('.progress-metrics .metric-row').first().click()
  await expect(page).toHaveURL(/status=solved/)
  await expect(page.getByText('贪心入门').first()).toBeVisible()
  await expect(page.getByRole('link', { name: '[ARC150 - B] 动态规划进阶' })).toHaveCount(0)

  await page.setViewportSize({ width: 390, height: 844 })
  await page.getByRole('button', { name: '打开更多筛选' }).click()
  await expect(page.getByText('筛选与排序')).toBeVisible()
})

test('workbench persists local draft, navigates stepper, transfers sample to scratchpad, submits via Ctrl+Enter, and syncs cross-tab logout', async ({
  page,
}) => {
  await mockLogin(page, 'user')

  await page.route('**/api/question/list?*', (route) =>
    route.fulfill({
      json: success({ records: [q1, q2], total: 2, current: 1, pageSize: 20 }),
    }),
  )
  await page.route('**/api/question/1001', (route) => route.fulfill({ json: success(q1Detail) }))
  await page.route('**/api/question/1002', (route) => route.fulfill({ json: success(q2Detail) }))
  await page.route('**/api/judge/languages', (route) =>
    route.fulfill({
      json: success([{ code: 'python', displayName: 'Python 3', toolchainVersion: '3.12' }]),
    }),
  )
  await page.route('**/api/judge/list?*', (route) =>
    route.fulfill({
      json: success({
        records: [
          {
            submitId: '880',
            questionId: '1001',
            status: 'ACCEPTED',
            language: 'python',
            judgeInfo: {
              reasonCode: 'ACCEPTED',
              message: '通过',
              passedCount: 1,
              totalCount: 1,
              time: 4,
              memory: 4096,
            },
            createdAt: '2026-11-29T07:00:00Z',
          },
        ],
        total: 1,
        current: 1,
        pageSize: 20,
      }),
    }),
  )

  let submitted = false
  await page.route('**/api/judge/submit', async (route) => {
    submitted = true
    await route.fulfill({
      status: 202,
      headers: { Location: '/api/judge/status/881' },
      json: success({ submitId: '881' }),
    })
  })
  await page.route('**/api/judge/status/881', (route) =>
    route.fulfill({
      json: success({
        submitId: '881',
        status: 'ACCEPTED',
        judgeInfo: {
          reasonCode: 'ACCEPTED',
          message: '通过',
          passedCount: 1,
          totalCount: 1,
          time: 3,
          memory: 4096,
        },
      }),
    }),
  )
  await page.route('**/api/judge/detail/881', (route) =>
    route.fulfill({
      json: success({
        submitId: '881',
        questionId: '1002',
        status: 'ACCEPTED',
        language: 'python',
        judgeInfo: {
          reasonCode: 'ACCEPTED',
          message: '通过',
          passedCount: 1,
          totalCount: 1,
          time: 3,
          memory: 4096,
        },
        createdAt: '2026-11-29T07:10:00Z',
      }),
    }),
  )

  await page.goto('/questions')
  await fillLogin(page)
  await page.getByRole('link', { name: '[ABC301 - A] 贪心入门' }).click()

  await expect(page).toHaveURL('/questions/1001')
  await expect(page.getByText('1 / 2')).toBeVisible()
  await expect(page.getByText('时间限制 2 s')).toBeVisible()
  await expect(page.getByText('内存限制 256 MiB')).toBeVisible()
  await expect(page.getByRole('link', { name: '查看原题' })).toHaveAttribute(
    'href',
    'https://atcoder.jp/contests/abc301/tasks/abc301_a',
  )

  await page.getByRole('button', { name: '增大字号' }).click()
  await expect(page.getByText('15px')).toBeVisible()

  await page.getByRole('button', { name: '转入自测' }).click()
  await expect(page.getByLabel('自定义标准输入')).toHaveValue('5\nTTAAT\n')

  await page.getByRole('tab', { name: '最近提交' }).click()
  await expect(page.locator('.history-row').first()).toContainText('4 ms')

  await page.getByRole('link', { name: '返回题库' }).click()
  await expect(page.getByRole('heading', { name: '继续上次做题' })).toBeVisible()
  await page.getByRole('link', { name: '继续做题' }).click()
  await expect(page).toHaveURL('/questions/1001')

  await page.getByRole('link', { name: '下一题' }).click()
  await expect(page).toHaveURL('/questions/1002')
  await expect(page.getByText('2 / 2')).toBeVisible()

  await page.evaluate(() => {
    localStorage.setItem('oj-draft:1002:python', 'print("custom-draft-42")\n')
  })
  await page.reload()
  await expect(page.getByText('本地草稿已保存')).toBeVisible()

  await page.keyboard.press('Control+Enter')
  await expect.poll(() => submitted).toBe(true)
  await expect(page).toHaveURL('/submissions/881')

  await page.evaluate(() => {
    localStorage.removeItem('oj-session')
    window.dispatchEvent(
      new StorageEvent('storage', {
        key: 'oj-session',
        newValue: null,
      }),
    )
  })
  await page.goto('/questions')
  await expect(page.getByRole('button', { name: '登录', exact: true })).toBeVisible()
})
