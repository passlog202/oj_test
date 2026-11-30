import { expect } from '@playwright/test'
import type { Page } from '@playwright/test'
import type { components as Core } from '../../src/api/generated/oj-core'

const credentials = { userAccount: 'test-account', userPassword: 'synthetic-password' }
export const success = <T>(data: T) => ({ code: 0 as const, message: 'ok', data })

export async function mockLogin(page: Page, role: 'admin' | 'user') {
  const login: Core['schemas']['Login'] = {
    token: 'synthetic',
    user: {
      id: '1',
      userAccount: credentials.userAccount,
      userName: '测试用户',
      userRole: role,
      userAvatar: null,
      userProfile: null,
    },
  }
  await page.route('**/api/user/current', async (route) => {
    await route.fulfill({ json: success(login.user) })
  })
  await page.route('**/api/user/login', async (route) => {
    expect(route.request().postDataJSON()).toEqual(credentials)
    await route.fulfill({ json: success(login) })
  })
}

export async function fillLogin(page: Page) {
  await page.getByLabel('账号').fill(credentials.userAccount)
  await page.getByLabel('密码').fill(credentials.userPassword)
  await page.getByRole('button', { name: '登录', exact: true }).click()
}
