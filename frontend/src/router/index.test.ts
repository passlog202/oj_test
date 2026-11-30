import { beforeEach, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { router, returnPath } from './index'
vi.hoisted(() => vi.stubGlobal('location', new URL('http://localhost')))
vi.mock('vue-router', async (importOriginal) => {
  const actual = await importOriginal<typeof import('vue-router')>()
  return { ...actual, createWebHistory: actual.createMemoryHistory }
})
beforeEach(() => setActivePinia(createPinia()))
it('redirects anonymous navigation with its query and fragment intact', async () => {
  await router.push('/admin/questions?current=2#list')
  expect(router.currentRoute.value.path).toBe('/login')
  expect(router.currentRoute.value.query.returnTo).toBe('/admin/questions?current=2#list')
})
it('only restores recognized same-origin protected pages', () => {
  expect(returnPath('/admin/questions?current=2#list')).toBe('/admin/questions?current=2#list')
  for (const value of [
    '//example.org',
    '/\\example.org',
    '/login',
    '/unknown',
    '/\nexample.org',
    null,
  ]) {
    expect(returnPath(value)).toBe('/questions')
  }
})
