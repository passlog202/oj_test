import { expect, test } from '@playwright/test'
import type { components as Admin } from '../../src/api/generated/oj-question-admin'
import type { operations } from '../../src/api/generated/oj-core'

import { fillLogin, mockLogin, success } from './session'

const questionId = '9007199254740993'
const revisionId = '9007199254740995'
test('creates a draft, reconciles a conflict, then publishes and takes the snapshot offline', async ({
  page,
}) => {
  type Draft = Admin['schemas']['QuestionDraftResponse']['data']
  type Published = Admin['schemas']['PublishedQuestionResponse']['data']
  type PublicList =
    operations['listQuestions']['responses'][200]['content']['application/json']['data']
  const path = `/admin/questions/${questionId}/draft`
  const api = `/api/question/${questionId}`
  const input: Admin['schemas']['QuestionFields'] = {
    title: '草稿标题',
    content: '请输出输入的整数。',
    difficulty: 0,
    tags: [],
  }
  const created: Admin['schemas']['CreatedQuestionResponse']['data'] = {
    questionId,
    draftVersion: 1,
    publicationVersion: 0,
    publicationStatus: 'DRAFT',
    publishedRevisionId: null,
  }
  const draft: Draft = {
    ...created,
    ...input,
    cases: [],
    caseCount: 0,
    timeLimitMs: null,
    memoryLimitKiB: null,
  }
  let published: PublicList['records'] = []
  let titleWrites = 0
  await mockLogin(page, 'admin')
  await page.route('**/api/question/admin/list?*', (route) =>
    route.fulfill({
      json: success<Admin['schemas']['QuestionDraftListResponse']['data']>({
        records: [],
        current: 1,
        pageSize: 20,
        total: 0,
      }),
    }),
  )
  await page.route('**/api/question', async (route) => {
    expect(route.request().postDataJSON()).toEqual(input)
    await route.fulfill({
      status: 201,
      headers: { Location: `/api/question/admin/${questionId}/draft` },
      json: success(created),
    })
  })
  await page.route(`**/api/question/admin/${questionId}/draft?*`, async (route) => {
    expect(new URL(route.request().url()).searchParams.get('includeCases')).toBe('true')
    expect(route.request().headers().authorization).toBe('Bearer synthetic')
    await route.fulfill({ json: success(draft) })
  })
  await page.route(`**${api}/draft`, async (route) => {
    titleWrites++
    expect(route.request().postDataJSON()).toEqual({
      title: '本地标题',
      content: draft.content,
      tags: draft.tags,
      difficulty: draft.difficulty,
      expectedDraftVersion: draft.draftVersion,
    })
    if (titleWrites === 1) {
      draft.title = '服务器标题'
      draft.content = '服务器更新了题面。'
      draft.draftVersion++
      await route.fulfill({
        status: 409,
        json: { code: 40900, message: 'conflict', data: { reasonCode: 'VERSION_CONFLICT' } },
      })
    } else {
      draft.title = '本地标题'
      draft.draftVersion++
      await route.fulfill({ status: 503 })
    }
  })
  await page.route(`**${api}/draft/cases`, async (route) => {
    const expected: Admin['schemas']['ReplaceQuestionCasesRequest'] = {
      expectedDraftVersion: 3,
      timeLimitMs: 1000,
      memoryLimitKiB: 65536,
      cases: [{ input: '7\n', expectedOutput: '7\n' }],
    }
    expect(route.request().postDataJSON()).toEqual(expected)
    Object.assign(draft, {
      draftVersion: 4,
      caseCount: 1,
      cases: expected.cases,
      timeLimitMs: expected.timeLimitMs,
      memoryLimitKiB: expected.memoryLimitKiB,
    })
    await route.fulfill({
      json: success<Admin['schemas']['CasesEditResponse']['data']>({
        draftVersion: 4,
        caseCount: 1,
      }),
    })
  })
  await page.route(`**${api}/publish`, async (route) => {
    expect(route.request().postDataJSON()).toEqual({
      expectedDraftVersion: 4,
      expectedPublicationVersion: 0,
    })
    const result: Published = {
      questionId,
      draftVersion: 4,
      publicationVersion: 1,
      publicationStatus: 'PUBLISHED',
      publishedRevisionId: revisionId,
    }
    Object.assign(draft, result)
    published = [
      {
        id: questionId,
        title: draft.title,
        content: null,
        difficulty: draft.difficulty,
        tags: draft.tags,
        submitNum: 0,
        acceptedNum: 0,
      },
    ]
    await route.fulfill({ json: success(result) })
  })
  await page.route(`**${api}/offline`, async (route) => {
    expect(route.request().postDataJSON()).toEqual({ expectedPublicationVersion: 1 })
    const result: Admin['schemas']['OfflineQuestionResponse']['data'] = {
      questionId,
      draftVersion: 4,
      publicationVersion: 2,
      publicationStatus: 'OFFLINE',
      publishedRevisionId: revisionId,
    }
    Object.assign(draft, result)
    published = []
    await route.fulfill({ json: success(result) })
  })
  await page.route('**/api/question/list?*', (route) =>
    route.fulfill({
      json: success<PublicList>({
        records: published,
        current: 1,
        pageSize: 20,
        total: published.length,
      }),
    }),
  )

  await page.goto('/admin/questions')
  await fillLogin(page)
  await page.getByRole('link', { name: '新建题目' }).click()
  await page.getByLabel('标题').fill(input.title)
  await page.getByLabel('题面 Markdown').fill(input.content)
  await page.getByText('预览题面', { exact: true }).click()
  await expect(page.locator('.question-content')).toHaveText(input.content)
  await page.getByRole('button', { name: '创建草稿' }).click()
  await expect(page).toHaveURL(path)
  const title = page.getByLabel('标题')
  await expect(title).toHaveValue(input.title)
  await title.fill('本地标题')
  const save = page.getByRole('button', { name: '保存题面' })
  await save.click()
  await expect(page.getByText('服务器草稿版本 2', { exact: false })).toBeVisible()
  await expect(title).toHaveValue('本地标题')
  await expect(save).toBeDisabled()
  await page.getByRole('button', { name: '保留我的修改并采用新版本' }).click()
  await expect(page.getByLabel('题面 Markdown')).toHaveValue('服务器更新了题面。')
  await save.click()
  await expect(page.getByText('写入结果待确认', { exact: false })).toBeVisible()
  await expect(page.getByText('服务器草稿版本 3', { exact: false })).toBeVisible()
  await page.getByRole('button', { name: '保留我的修改并采用新版本' }).click()
  await expect(page.getByText('草稿版本 3')).toBeVisible()
  await expect(save).toBeDisabled()

  await page.getByRole('tab', { name: '判题用例' }).click()
  await page.getByRole('button', { name: '添加用例' }).click()
  await page.getByLabel('输入', { exact: true }).fill('7\n')
  await page.getByLabel('预期输出').fill('7\n')
  await page.getByRole('button', { name: '保存用例与限制' }).click()
  await expect(page.getByText('草稿版本 4')).toBeVisible()
  await page.getByRole('button', { name: '发布草稿' }).click()
  await expect(page.getByText('发布版本 1')).toBeVisible()
  await page.getByRole('link', { name: '题库', exact: true }).click()
  await expect(page.getByRole('link', { name: '本地标题' })).toBeVisible()
  await page.goBack()
  await page.getByRole('button', { name: '下架题目' }).click()
  await page.getByRole('button', { name: '确认下架' }).click()
  await expect(page.getByText('发布版本 2')).toBeVisible()
  await expect(page.getByText(`发布快照 ${revisionId}`)).toBeVisible()
  await page.getByRole('link', { name: '题库', exact: true }).click()
  await expect(page.getByText('暂无题目')).toBeVisible()
})

test('does not fetch a draft when the signed-in role is user', async ({ page }) => {
  await mockLogin(page, 'user')
  let requested = false
  await page.route('**/api/question/admin/**', async (route) => {
    requested = true
    await route.fulfill({ status: 403 })
  })
  await page.goto(`/admin/questions/${questionId}/draft`)
  await fillLogin(page)
  await expect(page.getByRole('heading', { name: '没有管理权限' })).toBeVisible()
  await expect(page.getByRole('link', { name: '题目管理' })).toHaveCount(0)
  expect(requested).toBe(false)
})
