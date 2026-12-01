import { expect, test } from '@playwright/test'
import type { components as Admin } from '../../src/api/generated/oj-question-admin'
import type { components as Core, operations } from '../../src/api/generated/oj-core'
import { fillLogin, mockLogin, success } from './session'

const questionId = '9007199254740993'
const submitId = '9007199254740995'

const question: Core['schemas']['QuestionDetail'] = {
  id: questionId,
  title: '[ABC176 - A] 输出整数',
  content: [
    '输出读入的整数。',
    '',
    '### 样例输入 1',
    '',
    '```text',
    '42',
    '```',
    '',
    '### 样例输出 1',
    '',
    '```text',
    '42',
    '```',
  ].join('\n'),
  tags: ['入门', '模拟'],
  difficulty: 0,
  submitNum: 0,
  acceptedNum: 0,
  timeLimitMs: 1000,
  memoryLimitKiB: 65536,
}

const accepted: Core['schemas']['Status'] = {
  submitId,
  status: 'ACCEPTED',
  judgeInfo: {
    reasonCode: 'ACCEPTED',
    message: '通过',
    passedCount: 1,
    totalCount: 1,
    time: 3,
    memory: 65536,
  },
}

const metadata = { questionId, language: 'java' as const, createdAt: '2026-11-24T00:00:00Z' }

test.use({ viewport: { width: 390, height: 844 } })

test('renders mobile-first cards, workbench tabs, and bottom navigation without horizontal overflow', async ({
  page,
}) => {
  await mockLogin(page, 'admin')
  type QuestionList =
    operations['listQuestions']['responses'][200]['content']['application/json']['data']
  await page.route('**/api/question/list?*', (route) =>
    route.fulfill({
      json: success<QuestionList>({ records: [question], total: 1, current: 1, pageSize: 20 }),
    }),
  )
  await page.route(`**/api/question/${questionId}`, (route) =>
    route.fulfill({ json: success(question) }),
  )
  await page.route('**/api/judge/languages', (route) =>
    route.fulfill({
      json: success([{ code: 'java', displayName: 'Java', toolchainVersion: '21' }]),
    }),
  )
  await page.route('**/assets/CodeEditor-*.js', (route) => route.abort())
  await page.route('**/api/judge/submit', (route) =>
    route.fulfill({
      status: 202,
      headers: { Location: `/api/judge/status/${submitId}` },
      json: success({ submitId }),
    }),
  )
  await page.route(`**/api/judge/detail/${submitId}`, (route) =>
    route.fulfill({ json: success({ ...metadata, ...accepted }) }),
  )
  await page.route(`**/api/judge/progress/${submitId}?*`, (route) =>
    route.fulfill({ json: success({ submitId, progressCode: 'RESULT_READY' }) }),
  )
  await page.route('**/api/judge/list?*', (route) =>
    route.fulfill({
      json: success({
        records: [{ ...metadata, ...accepted }],
        current: 1,
        pageSize: 20,
        total: 1,
      }),
    }),
  )
  await page.route('**/api/question/admin/list?*', (route) =>
    route.fulfill({
      json: success<Admin['schemas']['QuestionDraftListResponse']['data']>({
        records: [
          {
            questionId,
            title: question.title,
            draftVersion: 1,
            publicationVersion: 1,
            publicationStatus: 'PUBLISHED',
            publishedRevisionId: '9007199254740998',
          },
        ],
        current: 1,
        pageSize: 20,
        total: 1,
      }),
    }),
  )
  await page.route('**/api/user/list?*', (route) =>
    route.fulfill({
      json: success({
        records: [
          {
            id: '1',
            userAccount: 'admin',
            userName: '管理员',
            userRole: 'admin',
            userAvatar: null,
            userProfile: null,
          },
        ],
        current: 1,
        pageSize: 20,
        total: 1,
      }),
    }),
  )

  await page.goto('/questions')
  await fillLogin(page)

  // Question list renders mobile card layout instead of NDataTable
  await expect(page.locator('.mobile-card-list .mobile-card')).toHaveCount(1)
  await expect(page.locator('.n-data-table')).toHaveCount(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)

  // Bottom tab bar is visible on mobile
  const tabbar = page.getByRole('navigation', { name: '站点导航' })
  await expect(tabbar).toBeVisible()
  await expect(tabbar.getByRole('button', { name: '管理' })).toBeVisible()

  // Navigate to question detail mobile workbench
  await page.getByRole('link', { name: question.title }).click()
  await expect(page.getByRole('tab', { name: '题面' })).toHaveAttribute('aria-selected', 'true')
  await expect(page.locator('.question-content')).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)

  // Switch to samples tab
  await page.getByRole('tab', { name: /样例/ }).click()
  await expect(page.getByRole('region', { name: '输入', exact: true })).toContainText('42')

  // Switch to coding tab and use quick symbol bar
  await page.getByRole('tab', { name: '编码' }).click()
  const editor = page.getByRole('textbox', { name: 'Java 源码' })
  await expect(editor).toBeVisible()
  await page.getByRole('button', { name: '{ }' }).click()
  await expect(editor).toHaveValue(/\{\}/)

  await page.getByRole('button', { name: '提交代码' }).click()
  await expect(page).toHaveURL(`/submissions/${submitId}`)
  await expect(page.getByText('通过用例 1 / 1')).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)

  // Navigate via bottom tab bar to submissions
  await tabbar.getByRole('link', { name: '我的提交' }).click()
  await expect(page.locator('.mobile-card-list .mobile-card')).toHaveCount(1)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)

  // Open mobile admin drawer and visit admin pages
  await tabbar.getByRole('button', { name: '管理' }).click()
  await page.getByRole('link', { name: '题目管理' }).click()
  await expect(page.locator('.mobile-card-list .mobile-card')).toHaveCount(1)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)

  await tabbar.getByRole('button', { name: '管理' }).click()
  await page.getByRole('link', { name: '用户管理' }).click()
  await expect(page.locator('.mobile-card-list .mobile-card')).toHaveCount(1)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
})
