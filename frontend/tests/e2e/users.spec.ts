import { expect, test } from '@playwright/test'
import type { components as Core } from '../../src/api/generated/oj-core'
import { fillLogin, mockLogin, success } from './session'

const publicUser: Core['schemas']['PublicUser'] = {
  id: '1',
  userName: '测试用户',
  userAvatar: null,
  userProfile: '初始简介',
}
const account = 'test-account'

test('loads and saves personal details and shows the public profile', async ({ page }) => {
  await mockLogin(page, 'user')
  let saved = publicUser
  let sessionExpired = false
  await page.route('**/api/user/current', (route) => {
    if (sessionExpired) return route.fulfill({ status: 401 })
    return route.fulfill({
      json: success({ ...saved, userAccount: account, userRole: 'user' }),
    })
  })
  await page.route('**/api/user/profile', (route) => {
    expect(route.request().method()).toBe('PUT')
    expect(route.request().postDataJSON()).toEqual({
      userName: '新昵称',
      userAvatar: null,
      userProfile: '新的个人简介',
    })
    saved = { ...publicUser, userName: '新昵称', userProfile: '新的个人简介' }
    return route.fulfill({ json: success(saved) })
  })
  await page.route('**/api/user/1', (route) => route.fulfill({ json: success(saved) }))

  await page.goto('/profile')
  await fillLogin(page)
  await expect(page.getByLabel('昵称')).toHaveValue('测试用户')
  const preview = page.getByRole('complementary', { name: '个人资料预览' })
  await page.getByLabel('昵称').fill('临时昵称')
  await page.getByLabel('个人简介').fill('临时简介')
  await expect(preview.getByRole('heading', { name: '临时昵称' })).toBeVisible()
  await expect(preview.getByText('临时简介')).toBeVisible()
  await expect(page.locator('#profile-bio-count')).toHaveText('4 / 512')
  await page.getByRole('button', { name: '撤销修改' }).click()
  await expect(page.getByLabel('昵称')).toHaveValue('测试用户')
  await expect(preview.getByText('初始简介')).toBeVisible()
  await page.getByLabel('昵称').fill('   ')
  await page.getByRole('button', { name: '保存资料' }).click()
  await expect(page.getByRole('alert')).toContainText('昵称须为')
  await page.getByLabel('昵称').fill('新昵称')
  await page.getByLabel('个人简介').fill('新的个人简介')
  await page.getByRole('button', { name: '保存资料' }).click()
  await expect(page.getByRole('status')).toHaveText('资料已保存。')
  await expect(page.getByRole('navigation')).toContainText('新昵称')
  await page.getByRole('link', { name: '查看公开资料' }).click()
  await expect(page).toHaveURL('/users/1')
  await expect(page.getByText('新的个人简介')).toBeVisible()
  await expect(page.getByText(account)).toHaveCount(0)
  await page.reload()
  await expect(page).toHaveURL('/users/1')
  await expect(page.getByText('新的个人简介')).toBeVisible()
  sessionExpired = true
  await page.reload()
  await expect(page).toHaveURL(/\/login\?returnTo=\/users\/1/)
})

test('loads a deep-linked admin user page and follows a string user ID', async ({ page }) => {
  await mockLogin(page, 'admin')
  const other = { ...publicUser, id: '9007199254740993', userName: '另一用户' }
  await page.route('**/api/user/list?*', (route) => {
    const query = new URL(route.request().url()).searchParams
    expect(query.get('current')).toBe('2')
    expect(query.get('pageSize')).toBe('20')
    return route.fulfill({
      json: success({
        records: [{ ...other, userAccount: 'other-account', userRole: 'user' }],
        current: 2,
        pageSize: 20,
        total: 21,
      }),
    })
  })
  await page.route(`**/api/user/${other.id}`, (route) => route.fulfill({ json: success(other) }))
  await page.goto('/admin/users?current=2')
  await fillLogin(page)
  await expect(page.getByRole('heading', { name: '用户管理' })).toBeVisible()
  await expect(page.getByRole('cell', { name: 'other-account' })).toBeVisible()
  await page.getByRole('link', { name: other.userName }).click()
  await expect(page).toHaveURL(`/users/${other.id}`)
  await expect(page.getByText(`用户编号 ${other.id}`)).toBeVisible()
})

for (const path of ['/admin/users', '/admin/submissions']) {
  test(`denies the administrator route ${path} to a regular user`, async ({ page }) => {
    await mockLogin(page, 'user')
    await page.goto(path)
    await fillLogin(page)
    await expect(page).toHaveURL('/forbidden')
    await expect(page.getByRole('navigation').getByRole('link', { name: '用户管理' })).toHaveCount(
      0,
    )
    await expect(page.getByRole('navigation').getByRole('link', { name: '全站提交' })).toHaveCount(
      0,
    )
  })
}

test('keeps a new login across tabs and restores it after refresh', async ({ context, page }) => {
  const secondTab = await context.newPage()
  let loginCount = 0
  const name = (token: string | null) =>
    token === 'Bearer session-two' ? '新会话用户' : '原会话用户'
  const profile = (token: string | null) => ({
    ...publicUser,
    userAccount: account,
    userName: name(token),
    userRole: 'user',
  })
  await context.route('**/api/user/current', (route) =>
    route.fulfill({ json: success(profile(route.request().headers()['authorization'] ?? null)) }),
  )
  await context.route('**/api/user/login', (route) => {
    const token = ++loginCount === 1 ? 'session-one' : 'session-two'
    return route.fulfill({ json: success({ token, user: profile('Bearer ' + token) }) })
  })

  await page.goto('/profile')
  await fillLogin(page)
  await expect(page.getByLabel('昵称')).toHaveValue('原会话用户')
  await secondTab.goto('/profile')
  await expect(secondTab.getByLabel('昵称')).toHaveValue('原会话用户')

  await page.goto('/login?returnTo=/profile')
  await fillLogin(page)
  await expect(page.getByLabel('昵称')).toHaveValue('新会话用户')
  await expect(secondTab.getByRole('button', { name: '退出', exact: true })).toBeVisible()
  await expect
    .poll(() => secondTab.evaluate(() => localStorage.getItem('oj-session')))
    .toContain('session-two')
  await secondTab.reload()
  await expect(secondTab.getByLabel('昵称')).toHaveValue('新会话用户')
})
