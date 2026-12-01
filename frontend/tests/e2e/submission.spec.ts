import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'
import type { components as Core, operations } from '../../src/api/generated/oj-core'
import { fillLogin, mockLogin, success } from './session'

const questionId = '9007199254740993'
const submitId = '9007199254740995'
const source = 'public class Main { public static void main(String[] args) {} }'
const traceId = '3f793350-5b06-4e34-83da-8208983f5cf9'
const question: Core['schemas']['QuestionDetail'] = {
  id: questionId,
  title: '[ABC176 - A] 输出整数',
  content: [
    '输出读入的整数。',
    String.raw`范围 $0 \leq X_i \leq 1000$，向下取整 $\lfloor a_1 x \rfloor$。`,
    '',
    '$$',
    String.raw`\frac{P_1}{Q_1} \neq \sqrt{x}`,
    '$$',
    '',
    '```text',
    '$N$',
    '```',
    '',
    '### 输入',
    '',
    '输入数据来自标准输入，格式如下：',
    '',
    '```',
    '$H$  $W$',
    String.raw`$A_{1,1}$ $A_{1,2}$ $\dots$ $A_{1,W}$`,
    '```',
    '',
    '```python',
    'print("$H$")',
    '```',
    '',
    '### 输出格式',
    '',
    '    $S_i$',
    '',
    '**样例输入 1**',
    '',
    '```text',
    '$W$',
    '```',
    '',
    '### 样例输出 1',
    '',
    '```',
    '42',
    '```',
    '',
    '### Sample Input 2',
    '',
    '```',
    '7 8',
    '```',
    '',
    '### Sample Output 2',
    '',
    '    15',
    '',
    '<b>原始标签</b>',
  ].join('\n'),
  tags: ['入门'],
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
    time: 2,
    memory: 65536,
  },
}
const metadata = { questionId, language: 'java' as const, createdAt: '2026-11-24T00:00:00Z' }

test('loads the administrator submission list with deep-linked filters and opens a result', async ({
  page,
}) => {
  await mockLogin(page, 'admin')
  await page.route('**/api/judge/list/all?*', (route) => {
    const query = new URL(route.request().url()).searchParams
    expect(query.get('current')).toBe('2')
    expect(query.get('questionId')).toBe(questionId)
    expect(query.get('status')).toBe('ACCEPTED')
    return route.fulfill({
      json: success({
        records: [{ ...metadata, ...accepted }],
        current: 2,
        pageSize: 20,
        total: 21,
      }),
    })
  })
  await page.route(`**/api/judge/detail/${submitId}`, (route) =>
    route.fulfill({ json: success({ ...metadata, ...accepted }) }),
  )
  await page.route(`**/api/judge/progress/${submitId}?*`, (route) =>
    route.fulfill({ json: success({ submitId, progressCode: 'RESULT_READY' }) }),
  )

  await page.goto(`/admin/submissions?current=2&questionId=${questionId}&status=ACCEPTED`)
  await fillLogin(page)
  await expect(page.getByRole('heading', { name: '全站提交' })).toBeVisible()
  await expect(page.getByLabel('题号')).toHaveValue(questionId)
  await page.getByRole('link', { name: submitId }).click()
  await expect(page).toHaveURL(`/submissions/${submitId}`)
  await expect(page.getByText('通过', { exact: true }).first()).toBeVisible()
})

async function mockQuestions(page: Page) {
  await page.route('**/api/judge/languages', (route) =>
    route.fulfill({
      json: success([
        { code: 'java', displayName: 'Java', toolchainVersion: '21' },
        { code: 'python', displayName: 'Python', toolchainVersion: '3.13' },
      ]),
    }),
  )
  type QuestionList =
    operations['listQuestions']['responses'][200]['content']['application/json']['data']
  await page.route('**/api/question/list?*', async (route) =>
    route.fulfill({
      json: success<QuestionList>({ records: [question], total: 1, current: 1, pageSize: 20 }),
    }),
  )
  await page.route(`**/api/question/${questionId}`, (route) =>
    route.fulfill({ json: success(question) }),
  )
}

test('searches with a string ID and reuses the submission key before showing the terminal result', async ({
  page,
}) => {
  await mockLogin(page, 'user')
  await mockQuestions(page)
  await page.route('**/assets/CodeEditor-*.js', (route) => route.abort())
  await page.route('**/assets/SubmissionDetailPage-*', (route) => route.abort())
  const keys: string[] = []
  await page.route('**/api/judge/submit', async (route) => {
    const request = route.request()
    keys.push(request.headers()['idempotency-key'] ?? '')
    expect(request.postDataJSON()).toEqual({ questionId, code: source, language: 'java' })
    if (keys.length === 1) {
      await route.fulfill({ status: 503, headers: { 'Retry-After': '1', 'X-Trace-Id': traceId } })
      return
    }
    await route.fulfill({
      status: 202,
      headers: { Location: `/api/judge/status/${submitId}` },
      json: success({ submitId }),
    })
  })
  const reads: string[] = []
  await page.route(`**/api/judge/detail/${submitId}`, (route) => {
    reads.push('detail')
    return route.fulfill({
      json: success<Core['schemas']['SubmissionDetail']>({ ...metadata, ...accepted }),
    })
  })
  let progressReads = 0
  await page.route(`**/api/judge/progress/${submitId}?*`, (route) => {
    reads.push('progress')
    const progressCode = ++progressReads === 1 ? 'SANDBOX_ACCEPTED' : 'RESULT_READY'
    return route.fulfill({ json: success({ submitId, progressCode }) })
  })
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

  await page.goto('/questions?current=2&title=from-link')
  await fillLogin(page)
  await expect(page.getByLabel('标题')).toHaveValue('from-link')
  await page.getByLabel('标题').fill('整数')
  await page.getByLabel('标签').fill('入门')
  const questionQuery = page.waitForRequest(
    (r) =>
      r.url().includes('/api/question/list?title=') ||
      new URL(r.url()).searchParams.get('title') === '整数',
  )
  await page.getByRole('button', { name: '搜索' }).click()
  const params = new URL((await questionQuery).url()).searchParams
  expect(params.get('tag')).toBe('入门')
  expect(params.get('current')).toBe('1')
  expect(new URL(page.url()).searchParams.get('title')).toBe('整数')
  await expect(
    page.getByRole('link', { name: question.title }).locator('.problem-code'),
  ).toHaveText('ABC176 · A')
  await page.getByRole('link', { name: question.title }).click()
  await expect(page.locator('.question-content')).toContainText('<b>原始标签</b>')
  await expect(page.locator('.question-content b')).toHaveCount(0)
  const statement = page.locator('.question-content')
  await expect(statement.locator('math')).toHaveCount(10)
  await expect(statement.locator('math').first()).toContainText('≤')
  await expect(statement.locator('math msub').first()).toHaveText('Xi')
  await expect(statement.locator('math').nth(1)).toContainText('⌊')
  await expect(statement.locator('math[display="block"] mfrac')).toHaveCount(1)
  await expect(statement.locator('math annotation')).toHaveCount(0)
  const format = statement.locator('.statement-format')
  await expect(format).toHaveCount(2)
  await expect(format.first().locator('math msub')).toHaveCount(3)
  await expect(format.first()).toContainText('…')
  expect(await format.first().textContent()).toMatch(/^H  W\n/)
  await expect(format.nth(1).locator('math msub')).toHaveText('Si')
  await expect(statement.locator('pre code')).toHaveText([
    '$N$\n',
    'print("$H$")\n',
    '$W$\n',
    '42\n',
    '7 8\n',
    '15\n',
  ])
  const samples = page.getByRole('region', { name: '样例输入输出' })
  await expect(samples.getByRole('region', { name: '输入', exact: true })).toContainText('$W$')
  await expect(samples.getByRole('region', { name: '输出', exact: true })).toContainText('42')
  await page.evaluate(() => {
    let clipboard = ''
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        writeText: async (text: string) => {
          clipboard = text
        },
        readText: async () => clipboard,
      },
    })
  })
  await statement.locator('.statement-sample').first().getByRole('button', { name: '复制' }).click()
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe('$W$\n')
  await samples.getByLabel('选择样例').selectOption({ label: '样例 2' })
  await expect(samples.getByRole('region', { name: '输入', exact: true })).toContainText('7 8')
  await expect(samples.getByRole('region', { name: '输出', exact: true })).toContainText('15')
  await samples.getByRole('button', { name: '复制样例输出' }).click()
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe('15\n')
  const editor = page.getByRole('textbox', { name: 'Java 源码' })
  await editor.fill('测'.repeat(21846))
  await expect(page.getByRole('button', { name: '提交代码' })).toBeDisabled()
  await editor.fill(source)
  await page.getByLabel('编程语言').selectOption('python')
  await page.getByRole('textbox', { name: 'Python 源码' }).fill('print(42)')
  await page.getByLabel('编程语言').selectOption('java')
  await expect(editor).toHaveValue(source)
  await page.getByRole('button', { name: '提交代码' }).click()
  await expect(page.getByRole('alert')).toContainText('提交结果未知')
  await expect(page.getByText(traceId, { exact: true })).toBeVisible()
  await page.getByRole('button', { name: '重试本次提交' }).click()
  expect(keys).toEqual([expect.stringMatching(/^[0-9a-f-]{36}$/), keys[0]])
  await expect(page).toHaveURL(`/submissions/${submitId}`)
  await expect(page.getByRole('heading', { name: '目标页面加载失败' })).toHaveCount(0)
  await expect(page.getByText('通过用例 1 / 1')).toBeVisible()
  await expect(page.getByText('最慢用例耗时 2 ms')).toBeVisible()
  await expect(page.getByText('峰值内存 65536 KiB')).toBeVisible()
  await expect(page.getByText('上海时间', { exact: false })).toBeVisible()
  expect(reads).toEqual(['progress', 'progress', 'detail'])
  await expect(page.getByRole('button', { name: '刷新结果' })).toBeDisabled()

  await page.getByRole('link', { name: '我的提交' }).click()
  await page.getByLabel('题号').fill(questionId)
  const submissionQuery = page.waitForRequest(
    (r) => new URL(r.url()).searchParams.get('questionId') === questionId,
  )
  await page.getByRole('button', { name: '搜索' }).click()
  expect(new URL((await submissionQuery).url()).searchParams.get('current')).toBe('1')
  await expect(page.getByRole('link', { name: submitId })).toBeVisible()
  expect(new URL(page.url()).searchParams.get('questionId')).toBe(questionId)
  await page.goBack()
  await expect(page.getByLabel('题号')).toHaveValue('')
  await page.goForward()
  await expect(page.getByLabel('题号')).toHaveValue(questionId)
})

test('keeps the draft when the catalog fails or the selected language is disabled', async ({
  page,
}) => {
  await mockLogin(page, 'user')
  await mockQuestions(page)
  await page.route('**/assets/CodeEditor-*.js', (route) => route.abort())
  let catalogReads = 0
  await page.route('**/api/judge/languages', (route) => {
    catalogReads += 1
    if (catalogReads === 1) {
      return route.fulfill({
        status: 503,
        json: { code: 50300, message: 'Unavailable', data: null },
      })
    }
    return route.fulfill({
      json: success(
        catalogReads === 2
          ? [{ code: 'java', displayName: 'Java', toolchainVersion: '21' }]
          : [{ code: 'python', displayName: 'Python', toolchainVersion: '3.13' }],
      ),
    })
  })
  const requests: Array<{ key: string | undefined; body: Core['schemas']['Submission'] }> = []
  await page.route('**/api/judge/submit', (route) => {
    requests.push({
      key: route.request().headers()['idempotency-key'],
      body: route.request().postDataJSON(),
    })
    if (requests.length === 1) {
      return route.fulfill({
        status: 400,
        json: { code: 40000, message: 'Bad Request', data: { reasonCode: 'LANGUAGE_UNAVAILABLE' } },
      })
    }
    return route.fulfill({
      status: 202,
      headers: { Location: `/api/judge/status/${submitId}` },
      json: success({ submitId }),
    })
  })
  await page.route(`**/api/judge/detail/${submitId}`, (route) =>
    route.fulfill({ json: success({ ...metadata, ...accepted, language: 'python' }) }),
  )
  await page.route(`**/api/judge/progress/${submitId}?*`, (route) =>
    route.fulfill({ json: success({ submitId, progressCode: 'RESULT_READY' }) }),
  )

  await page.goto(`/questions/${questionId}`)
  await fillLogin(page)
  const submit = page.getByRole('button', { name: '提交代码' })
  await expect(submit).toBeDisabled()
  await page.getByRole('button', { name: '重新加载' }).click()
  const editor = page.getByRole('textbox', { name: 'Java 源码' })
  await editor.fill(source)
  await submit.click()
  await expect(page.getByText('该语言已不可用，请重新选择')).toBeVisible()
  await expect(editor).toHaveValue(source)
  await expect(submit).toBeDisabled()

  await page.getByLabel('编程语言').selectOption('python')
  await page.getByRole('textbox', { name: 'Python 源码' }).fill('print(42)')
  await submit.click()
  await expect(page).toHaveURL(`/submissions/${submitId}`)
  await expect(page.getByText('· Python ·', { exact: false })).toBeVisible()
  expect(requests.map(({ body }) => body)).toEqual([
    { questionId, code: source, language: 'java' },
    { questionId, code: 'print(42)', language: 'python' },
  ])
  expect(requests[1]?.key).not.toBe(requests[0]?.key)
})

test('preserves the submission return path when a polling request gets 401', async ({ page }) => {
  await mockLogin(page, 'user')
  const path = `/submissions/${submitId}`
  let reads = 0
  await page.route(`**/api/judge/progress/${submitId}?*`, (route) => {
    reads++
    if (reads === 2) return route.fulfill({ status: 401 })
    return route.fulfill({
      json: success({ submitId, progressCode: reads === 1 ? 'QUEUED' : 'RESULT_READY' }),
    })
  })
  await page.route(`**/api/judge/detail/${submitId}`, (route) =>
    route.fulfill({ json: success({ ...metadata, ...accepted }) }),
  )

  await page.goto(path)
  await fillLogin(page)
  await expect(page.getByText('等待判题', { exact: true })).toBeVisible()
  await expect(page.getByRole('heading', { name: '登录' })).toBeVisible()
  expect(new URL(page.url()).searchParams.get('returnTo')).toBe(path)
  await fillLogin(page)
  await expect(page).toHaveURL(path)
  await expect(page.getByText('通过用例 1 / 1')).toBeVisible()
  await expect(page.getByText('最慢用例耗时 2 ms')).toBeVisible()
  await expect(page.getByText('峰值内存 65536 KiB')).toBeVisible()
  await page.reload()
  await expect(page).toHaveURL(path)
  await expect(page.getByText('通过用例 1 / 1')).toBeVisible()
})

test('renders wrong answer and compile error from deep links and handles unavailable submissions alike', async ({
  page,
}) => {
  const wrongId = '9007199254740996'
  const compileId = '9007199254740997'
  const fixtures: Record<string, Core['schemas']['Status']> = {
    [wrongId]: {
      submitId: wrongId,
      status: 'WRONG_ANSWER',
      judgeInfo: {
        reasonCode: 'WRONG_ANSWER',
        message: '输出不同',
        passedCount: 0,
        totalCount: 1,
        time: 1,
        memory: 65536,
      },
    },
    [compileId]: {
      submitId: compileId,
      status: 'COMPILE_ERROR',
      judgeInfo: {
        reasonCode: 'COMPILE_ERROR',
        message: '无法编译',
        passedCount: 0,
        totalCount: 1,
        time: null,
        memory: null,
      },
    },
  }
  await mockLogin(page, 'user')
  await page.route('**/api/judge/progress/*?*', async (route) => {
    const id = new URL(route.request().url()).pathname.split('/').at(-1) ?? ''
    if (fixtures[id])
      await route.fulfill({ json: success({ submitId: id, progressCode: 'RESULT_READY' }) })
    else await route.fulfill({ status: 404 })
  })
  await page.route('**/api/judge/detail/*', async (route) => {
    const id = new URL(route.request().url()).pathname.split('/').at(-1) ?? ''
    const fixture = fixtures[id]
    if (fixture) await route.fulfill({ json: success({ ...metadata, ...fixture }) })
    else await route.fulfill({ status: 404 })
  })
  await page.route('**/api/judge/list?*', (route) =>
    route.fulfill({
      json: success({
        records: Object.values(fixtures).map((status) => ({ ...metadata, ...status })),
        total: 2,
        current: 1,
        pageSize: 20,
      }),
    }),
  )
  await page.goto(`/submissions/${wrongId}`)
  await fillLogin(page)
  await expect(page.getByText('答案错误', { exact: true })).toBeVisible()
  await page.getByRole('link', { name: '我的提交' }).click()
  await page.getByRole('link', { name: compileId }).click()
  await expect(page.getByText('编译错误', { exact: true })).toBeVisible()
  await expect(page.getByText('最慢用例耗时 未测得')).toBeVisible()
  await expect(page.getByText('峰值内存 未测得')).toBeVisible()
  for (const id of ['9007199254740998', '9007199254740999']) {
    await page.goto(`/submissions/${id}`)
    await expect(page.getByRole('alert')).toHaveText('资源不存在或已不可用')
    await expect(page.getByRole('button', { name: '刷新结果' })).toBeDisabled()
  }
})

test('loads Monaco on demand, preserves source, and follows the system theme', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' })
  await mockLogin(page, 'user')
  await mockQuestions(page)
  const editorRequests: string[] = []
  page.on('request', (request) => {
    if (/\/assets\/CodeEditor-.*\.js$/.test(request.url())) editorRequests.push(request.url())
  })
  await page.goto('/questions')
  await fillLogin(page)
  const link = page.getByRole('link', { name: question.title })
  await expect(link).toBeVisible()
  expect(editorRequests).toEqual([])
  await link.click()
  const plainEditor = page.getByRole('textbox', { name: 'Java 源码' })
  await plainEditor.fill('class Example')
  expect(editorRequests).toEqual([])
  const worker = page.waitForEvent('worker', (entry) => entry.url().includes('editor.worker-'))
  await page.getByRole('button', { name: '启用增强编辑器' }).click()
  const editor = page.locator('.monaco-editor')
  await expect(editor).toBeVisible()
  await expect(editor).toHaveClass(/\bvs-dark\b/)
  expect(editorRequests).toHaveLength(1)
  await editor.locator('.view-lines').click()
  await expect(editor.locator('.view-lines')).toContainText(/class\s+Example/)
  await page.keyboard.press('Control+Space')
  expect(new URL((await worker).url()).origin).toBe(new URL(page.url()).origin)
  await page.emulateMedia({ colorScheme: 'light' })
  await expect(editor).toHaveClass(/\bvs\b/)
  await expect(editor).not.toHaveClass(/\bvs-dark\b/)
})

test('loads KaTeX only for formulas and shows the statement while the chunk loads', async ({
  page,
}) => {
  await mockLogin(page, 'user')
  await mockQuestions(page)
  const plain = [
    '先显示这段题面。',
    '',
    '行内代码：`$literal$`',
    '',
    '```text',
    '$fence$',
    '```',
    '',
    '## 样例输入',
    '',
    '```',
    '$sample$',
    '```',
  ].join('\n')
  let content = plain
  await page.route(`**/api/question/${questionId}`, (route) =>
    route.fulfill({ json: success({ ...question, content }) }),
  )
  let mathRequests = 0
  let allowMath!: () => void
  const releaseMath = new Promise<void>((resolve) => {
    allowMath = resolve
  })
  await page.route('**/assets/questionKatex-*.js', async (route) => {
    mathRequests += 1
    await releaseMath
    await route.continue()
  })
  try {
    await page.goto(`/questions/${questionId}`)
    await fillLogin(page)
    const statement = page.locator('.question-content')
    await expect(statement).toContainText('$sample$')
    await expect(statement.locator('math')).toHaveCount(0)
    expect(mathRequests).toBe(0)

    content = String.raw`先显示这段题面。公式 \(x^2\)。`
    await page.reload()
    await expect(statement).toContainText('先显示这段题面。')
    await expect(statement).toContainText(String.raw`\(x^2\)`)
    await expect.poll(() => mathRequests).toBe(1)
    allowMath()
    await expect(statement.locator('math msup')).toHaveText('x2')
  } finally {
    allowMath()
  }
})
