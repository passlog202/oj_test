import { randomUUID } from 'node:crypto'
import { expect, test, type APIRequestContext, type Page } from '@playwright/test'

type Credentials = { userAccount: string; userPassword: string }
const echo = 'import sys\nsys.stdout.buffer.write(sys.stdin.buffer.read())\n'

async function login(page: Page, credentials: Credentials) {
  await page.goto('/login?returnTo=/contests')
  await page.getByLabel('账号', { exact: true }).fill(credentials.userAccount)
  await page.getByLabel('密码', { exact: true }).fill(credentials.userPassword)
  await page.getByRole('button', { name: '登录', exact: true }).click()
  await expect(page.getByRole('heading', { name: '竞赛', exact: true })).toBeVisible()
}

async function prepareQuestion(api: APIRequestContext, credentials: Credentials, title: string) {
  const session = await api.post('/api/user/login', { data: credentials })
  expect(session.status()).toBe(200)
  const headers = { Authorization: 'Bearer ' + (await session.json()).data.token }

  const draft = await api.post('/api/question', {
    headers,
    data: { title, content: '回显标准输入。', tags: ['e2e'], difficulty: 0 },
  })
  expect(draft.status()).toBe(201)
  const questionId: string = (await draft.json()).data.questionId
  const cases = await api.put(`/api/question/${questionId}/draft/cases`, {
    headers,
    data: {
      expectedDraftVersion: 1,
      timeLimitMs: 1500,
      memoryLimitKiB: 131072,
      cases: [{ input: 'hello\n', expectedOutput: 'hello\n' }],
    },
  })
  expect(cases.status()).toBe(200)
  const publication = await api.post(`/api/question/${questionId}/publish`, {
    headers,
    data: { expectedDraftVersion: 2, expectedPublicationVersion: 0 },
  })
  expect(publication.status()).toBe(200)
  return questionId
}

test('管理员建赛，参赛者完成真实判题，封榜公开待定并在解榜后显示 AC', async ({
  browser,
  page,
  request,
  baseURL,
}) => {
  const userAccount = process.env.OJ_QA_ADMIN_ACCOUNT
  const userPassword = process.env.OJ_QA_ADMIN_PASSWORD
  if (!userAccount || !userPassword)
    throw new Error('Configure disposable QA administrator credentials')

  const admin = { userAccount, userPassword }
  const reader = { userAccount: 'e2e-' + randomUUID().slice(0, 12), userPassword: randomUUID() }
  const signUp = await request.post('/api/user/register', { data: reader })
  expect(signUp.status()).toBe(200)
  const title = '端到端竞赛 ' + randomUUID().slice(0, 8)
  const questionTitle = '端到端回显题 ' + randomUUID().slice(0, 8)
  const questionId = await prepareQuestion(request, admin, questionTitle)

  const secondContext = await browser.newContext({ baseURL, timezoneId: 'UTC' })
  try {
    const contestant = await secondContext.newPage()
    await Promise.all([login(page, admin), login(contestant, reader)])
    await test.step('创建并发布赛程，普通用户报名', async () => {
      await page.getByRole('link', { name: '创建竞赛' }).click()
      await page.getByLabel('竞赛名称').fill(title)
      await page.getByLabel('题目 ID').fill(questionId)
      const now = Date.now()
      const at = (seconds: number) => new Date(now + seconds * 1000).toISOString().slice(0, 19)
      await page.getByLabel('开始时间').fill(at(14))
      await page.getByLabel('封榜时间（可选）').fill(at(22))
      await page.getByLabel('结束时间').fill(at(45))
      await page.getByRole('button', { name: '保存草稿' }).click()
      await page.getByRole('button', { name: '发布竞赛' }).click()

      const nav = contestant.getByRole('navigation', { name: '站点导航' })
      await nav.getByRole('link', { name: '题库', exact: true }).click()
      await nav.getByRole('link', { name: '竞赛', exact: true }).click()
      await contestant.getByRole('link', { name: title, exact: true }).click()
      await contestant.getByRole('button', { name: '报名参赛' }).click()
      await expect(contestant.getByText('已报名', { exact: true })).toBeVisible()
      await expect(contestant.getByRole('link', { name: questionTitle })).toHaveCount(0)
    })

    await test.step('封榜期间提交 Python，真实沙箱返回 AC', async () => {
      await expect(contestant.getByText('封榜中', { exact: true })).toBeVisible({ timeout: 35_000 })
      await contestant.getByRole('link', { name: questionTitle, exact: true }).click()
      const source = contestant.getByRole('textbox', { name: 'Python 源码' })
      await expect(source).toBeVisible()
      await source.evaluate((element, text) => {
        if (element instanceof HTMLTextAreaElement) {
          element.value = text
          element.dispatchEvent(new Event('input', { bubbles: true }))
        } else {
          const clipboardData = new DataTransfer()
          clipboardData.setData('text/plain', text)
          ;(element as HTMLElement).focus()
          element.dispatchEvent(
            new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }),
          )
        }
      }, echo)
      await contestant.getByRole('button', { name: '提交代码' }).click()
      await expect(contestant.getByRole('heading', { name: '提交详情' })).toBeVisible()
      await expect(contestant.getByText('ACCEPTED · ACCEPTED')).toBeVisible({ timeout: 20_000 })
      await contestant.getByRole('link', { name: '返回竞赛' }).click()
      await expect(contestant.getByRole('cell', { name: '待定 1', exact: true })).toBeVisible()
      await page.getByRole('switch', { name: '查看管理员全量榜' }).click()
      await expect(page.getByRole('cell', { name: '0 分钟', exact: true })).toBeVisible()
    })

    await test.step('赛后解榜，公开榜自动刷新', async () => {
      const reveal = page.getByRole('button', { name: '解榜', exact: true })
      await expect(reveal).toBeVisible({ timeout: 45_000 })
      await reveal.click()
      await page.getByRole('button', { name: '确认', exact: true }).click()
      await expect(contestant.getByText('已解榜', { exact: true })).toBeVisible({ timeout: 10_000 })
      await expect(contestant.getByRole('cell', { name: '0 分钟', exact: true })).toBeVisible()
    })
  } finally {
    await secondContext.close()
  }
})
