import { createRouter, createWebHistory } from 'vue-router'
import { useSessionStore } from '../stores/session'
import SubmissionDetailPage from '../pages/SubmissionDetailPage.vue'
import type { Component } from 'vue'
export class RouteResourceError extends Error {
  constructor(readonly resourceCause: unknown) {
    super('页面资源加载失败')
  }
}
function loadPage(load: () => Promise<{ default: Component }>) {
  return async () => {
    try {
      return (await load()).default
    } catch (cause) {
      throw new RouteResourceError(cause)
    }
  }
}
export const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', redirect: '/questions' },
    {
      path: '/submissions',
      meta: { protected: true },
      component: loadPage(() => import('../pages/SubmissionListPage.vue')),
    },
    {
      path: '/questions/:questionId([1-9][0-9]{0,18})',
      props: true,
      meta: { protected: true },
      component: loadPage(() => import('../pages/QuestionDetailPage.vue')),
    },
    {
      path: '/submissions/:submitId([1-9][0-9]{0,18})',
      props: true,
      meta: { protected: true },
      // An accepted submission must open its result without fetching another page chunk.
      component: SubmissionDetailPage,
    },
    { path: '/login', component: loadPage(() => import('../pages/LoginPage.vue')) },
    { path: '/register', component: loadPage(() => import('../pages/RegisterPage.vue')) },
    { path: '/forbidden', component: loadPage(() => import('../pages/ForbiddenPage.vue')) },
    {
      path: '/questions',
      meta: { protected: true },
      component: loadPage(() => import('../pages/QuestionListPage.vue')),
    },
    {
      path: '/admin/questions',
      meta: { protected: true, admin: true },
      component: loadPage(() => import('../pages/admin/AdminQuestionListPage.vue')),
    },
    {
      path: '/profile',
      meta: { protected: true },
      component: loadPage(() => import('../pages/ProfilePage.vue')),
    },
    {
      path: '/users/:userId([1-9][0-9]{0,18})',
      props: true,
      meta: { protected: true },
      component: loadPage(() => import('../pages/UserProfilePage.vue')),
    },
    {
      path: '/admin/users',
      meta: { protected: true, admin: true },
      component: loadPage(() => import('../pages/admin/AdminUserListPage.vue')),
    },
    {
      path: '/admin/submissions',
      props: { all: true },
      meta: { protected: true, admin: true },
      component: loadPage(() => import('../pages/SubmissionListPage.vue')),
    },
    {
      path: '/admin/questions/new',
      meta: { protected: true, admin: true },
      component: loadPage(() => import('../pages/admin/AdminQuestionDraftPage.vue')),
    },
    {
      path: '/admin/questions/:questionId([1-9][0-9]{0,18})/draft',
      meta: { protected: true, admin: true },
      component: loadPage(() => import('../pages/admin/AdminQuestionDraftPage.vue')),
      props: true,
    },
    {
      path: '/contests',
      meta: { protected: true },
      component: loadPage(() => import('../pages/contests/ContestListPage.vue')),
    },
    {
      path: '/contests/:contestId([1-9][0-9]{0,18})',
      props: true,
      meta: { protected: true },
      component: loadPage(() => import('../pages/contests/ContestDetailPage.vue')),
    },
    {
      path: '/contests/:contestId([1-9][0-9]{0,18})/questions/:questionId([1-9][0-9]{0,18})',
      props: true,
      meta: { protected: true },
      component: loadPage(() => import('../pages/contests/ContestProblemPage.vue')),
    },
    {
      path: '/admin/contests/new',
      meta: { protected: true, admin: true },
      component: loadPage(() => import('../pages/contests/ContestCreatePage.vue')),
    },
    { path: '/:pathMatch(.*)*', component: loadPage(() => import('../pages/NotFoundPage.vue')) },
  ],
})
export function returnPath(value: unknown) {
  if (
    typeof value !== 'string' ||
    !value.startsWith('/') ||
    value.startsWith('//') ||
    Array.from(value).some((c) => c === '\\' || c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127)
  )
    return '/questions'
  const url = new URL(value, location.origin)
  if (url.origin !== location.origin) return '/questions'
  const target = router.resolve(url.pathname + url.search + url.hash)
  return target.meta.protected ? target.fullPath : '/questions'
}
router.beforeEach(async (to) => {
  const session = useSessionStore()
  if (!session.ready) await session.restore()
  if (to.meta.protected && !session.token)
    return { path: '/login', query: { returnTo: to.fullPath } }
  if (to.meta.admin && !session.isAdmin) return '/forbidden'
})
