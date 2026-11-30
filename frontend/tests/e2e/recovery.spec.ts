import { expect, test } from '@playwright/test'
import { fillLogin, mockLogin, success } from './session'

test('keeps the current page and its inputs when the next route cannot load', async ({ page }) => {
  await mockLogin(page, 'user')
  await page.route('**/api/question/list?*', (route) =>
    route.fulfill({ json: success({ records: [], total: 0, current: 1, pageSize: 20 }) }),
  )
  await page.route('**/assets/SubmissionListPage-*', (route) => route.abort())
  await page.goto('/questions')
  await fillLogin(page)
  const title = page.getByLabel('标题')
  await title.fill('未搜索的内容')
  await page.getByRole('link', { name: '我的提交' }).click()
  await expect(page.getByRole('heading', { name: '目标页面加载失败' })).toBeVisible()
  await expect(page).toHaveURL('/questions')
  await expect(title).toHaveValue('未搜索的内容')
  await expect(page.getByRole('button', { name: '刷新并打开目标页面' })).toBeVisible()
})

test('shows static recovery when the initial route chunk fails', async ({ page }) => {
  await page.route('**/assets/NotFoundPage-*', (route) => route.abort())
  await page.goto('/unavailable-page')
  await expect(
    page.locator('#startup-recovery').getByRole('link', { name: '刷新页面' }),
  ).toBeVisible()
  await expect(page.locator('#app')).toBeEmpty()
})

test('keeps layout notifications out of the runtime banner and still reports script errors', async ({
  page,
}) => {
  await page.goto('/login')
  await expect(page.getByRole('heading', { name: '登录' })).toBeVisible()
  const diagnostic = await page.evaluate(
    () =>
      new Promise<string>((resolve) => {
        const element = document.createElement('div')
        document.body.append(element)
        const observer = new ResizeObserver(() => {
          element.style.width = '19px'
        })
        window.addEventListener(
          'error',
          (event) => {
            observer.disconnect()
            element.remove()
            resolve(event.message)
          },
          { once: true },
        )
        observer.observe(element)
      }),
  )
  expect(diagnostic).toContain('ResizeObserver loop')
  const notice = page.locator('#runtime-notice')
  await expect(notice).toBeHidden()
  await page.evaluate(() => {
    setTimeout(() => {
      throw new Error('synthetic runtime failure')
    }, 0)
  })
  await expect(notice).toBeVisible()
})
