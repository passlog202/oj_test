<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import {
  NButton,
  NConfigProvider,
  NDialogProvider,
  NDrawer,
  NDrawerContent,
  NMessageProvider,
  NTag,
  NTooltip,
  darkTheme,
  dateZhCN,
  zhCN,
  type GlobalThemeOverrides,
} from 'naive-ui'
import {
  Activity,
  BookOpen,
  FileEdit,
  History,
  LogOut,
  Menu,
  Monitor,
  Moon,
  ShieldCheck,
  Sun,
  Trophy,
  User,
  Users,
  WifiOff,
} from '@lucide/vue'
import { useRoute, useRouter } from 'vue-router'
import PageErrorBoundary from './components/PageErrorBoundary.vue'
import { useResponsive } from './composables/useResponsive'
import { useThemeMode } from './composables/useThemeMode'
import { RouteResourceError } from './router'
import { useSessionStore } from './stores/session'
import { reportError } from './utils/diagnostics'

const session = useSessionStore()
const router = useRouter()
const route = useRoute()
const { isMobile } = useResponsive()
const { preference, isDark, cycleTheme } = useThemeMode()

const notice = ref('')
const failedPath = ref('')
const offline = ref(!navigator.onLine)
const drawerOpen = ref(false)

const unsubscribe = router.onError((cause, to) => {
  if (cause instanceof RouteResourceError) {
    reportError('resource-error', cause.resourceCause)
    failedPath.value = to.fullPath
  } else {
    reportError('app-error', cause)
  }
})

const navigation = [
  { to: '/questions', label: '题库', icon: BookOpen },
  { to: '/contests', label: '竞赛', icon: Trophy },
  { to: '/submissions', label: '我的提交', icon: History },
  { to: '/profile', label: '个人资料', alias: '/users', icon: User },
]

const adminNavigation = [
  { to: '/admin/questions', label: '题目管理', icon: FileEdit },
  { to: '/admin/users', label: '用户管理', icon: Users },
  { to: '/admin/submissions', label: '全站提交', icon: Activity },
]

function isCurrent(path: string, alias = path) {
  return [path, alias].some((base) => route.path === base || route.path.startsWith(base + '/'))
}

const isAdminRoute = computed(() => adminNavigation.some((item) => isCurrent(item.to)))

const themeLabel = computed(() =>
  preference.value === 'auto'
    ? '主题：跟随系统'
    : preference.value === 'dark'
      ? '主题：深色模式'
      : '主题：浅色模式',
)

const themeOverrides = computed<GlobalThemeOverrides>(() => ({
  common: {
    fontFamily: 'var(--oj-ui-font)',
    fontFamilyMono: 'var(--oj-code-font)',
    primaryColor: isDark.value ? '#9bc4ff' : '#215fc0',
    primaryColorHover: isDark.value ? '#b4d4ff' : '#1a50a5',
    primaryColorPressed: isDark.value ? '#77abed' : '#174485',
    borderRadius: '8px',
  },
  Input: {
    placeholderColor: 'var(--oj-muted)',
    border: '1px solid var(--oj-border)',
  },
  InternalSelection: {
    placeholderColor: 'var(--oj-muted)',
    border: '1px solid var(--oj-border)',
  },
  Tag: {
    textColorSuccess: 'var(--oj-success)',
    colorSuccess: 'var(--oj-success-bg)',
    colorBorderedSuccess: 'var(--oj-success-bg)',
    textColorWarning: 'var(--oj-warning)',
    colorWarning: 'var(--oj-warning-bg)',
    colorBorderedWarning: 'var(--oj-warning-bg)',
    textColorError: 'var(--oj-error)',
    colorError: 'var(--oj-error-background)',
    colorBorderedError: 'var(--oj-error-background)',
    textColorInfo: 'var(--oj-info)',
    colorInfo: 'var(--oj-info-bg)',
    colorBorderedInfo: 'var(--oj-info-bg)',
  },
  DataTable: {
    borderRadius: '0',
    borderColor: 'var(--oj-border)',
    tdColor: 'var(--oj-surface)',
    thColor: 'var(--oj-subtle)',
    tdColorHover: 'var(--oj-hover)',
    thTextColor: 'var(--oj-muted)',
    tdTextColor: 'var(--oj-ink)',
    thFontWeight: '650',
    thPaddingMedium: '10px 16px',
    tdPaddingMedium: '10px 16px',
    emptyPadding: '44px 16px',
  },
}))

function updateConnection() {
  offline.value = !navigator.onLine
}

onMounted(() => {
  window.addEventListener('online', updateConnection)
  window.addEventListener('offline', updateConnection)
})

onUnmounted(() => {
  unsubscribe()
  window.removeEventListener('online', updateConnection)
  window.removeEventListener('offline', updateConnection)
})

watch(
  () => route.fullPath,
  () => {
    failedPath.value = ''
    drawerOpen.value = false
  },
)

watch(
  () => session.token,
  (token) => {
    if (!token) {
      drawerOpen.value = false
      if (route.meta.protected) {
        void router.replace({ path: '/login', query: { returnTo: route.fullPath } }).catch(() => {})
      }
    }
  },
)

async function signOut() {
  notice.value = ''
  drawerOpen.value = false
  try {
    await session.logout()
  } catch {
    notice.value = '已退出本地会话，服务端撤销结果未知。'
  }
}

async function retry() {
  const target = failedPath.value
  failedPath.value = ''
  await router.push(target).catch(() => {})
}

function reload() {
  window.location.assign(failedPath.value)
}
</script>

<template>
  <NConfigProvider
    :theme="isDark ? darkTheme : null"
    :theme-overrides="themeOverrides"
    :locale="zhCN"
    :date-locale="dateZhCN"
  >
    <NMessageProvider>
      <NDialogProvider>
        <a class="skip-link" href="#main-content">跳至主要内容</a>
        <header class="site-header">
          <div class="bar">
            <RouterLink class="brand" to="/questions">
              <span class="brand-mark" aria-hidden="true">&lt;/&gt;</span>
              <span>在线判题系统</span>
            </RouterLink>

            <nav v-if="session.token && !isMobile" class="site-nav" aria-label="站点导航">
              <div class="nav-group">
                <RouterLink
                  v-for="item in navigation"
                  :key="item.to"
                  :to="item.to"
                  :class="{ 'nav-current': isCurrent(item.to, item.alias) }"
                >
                  <component :is="item.icon" :size="16" aria-hidden="true" />
                  <span>{{ item.label }}</span>
                </RouterLink>
              </div>
              <div v-if="session.isAdmin" class="nav-group" aria-label="后台管理">
                <RouterLink
                  v-for="item in adminNavigation"
                  :key="item.to"
                  :to="item.to"
                  :class="{ 'nav-current': isCurrent(item.to) }"
                >
                  <component :is="item.icon" :size="16" aria-hidden="true" />
                  <span>{{ item.label }}</span>
                </RouterLink>
              </div>
              <div class="header-actions">
                <NTooltip>
                  <template #trigger>
                    <button
                      class="icon-btn"
                      type="button"
                      :title="themeLabel"
                      :aria-label="themeLabel"
                      @click="cycleTheme"
                    >
                      <Monitor v-if="preference === 'auto'" :size="16" aria-hidden="true" />
                      <Moon v-else-if="preference === 'dark'" :size="16" aria-hidden="true" />
                      <Sun v-else :size="16" aria-hidden="true" />
                    </button>
                  </template>
                  {{ themeLabel }}
                </NTooltip>
                <div class="account">
                  <span v-if="session.user?.userName" class="avatar-initial" aria-hidden="true">
                    {{ Array.from(session.user.userName)[0] }}
                  </span>
                  <span class="account-name">{{ session.user?.userName }}</span>
                  <button class="sign-out" type="button" @click="signOut">
                    <LogOut :size="13" aria-hidden="true" />
                    <span>退出</span>
                  </button>
                </div>
              </div>
            </nav>

            <div v-else class="mobile-top-actions">
              <button
                class="icon-btn"
                type="button"
                :title="themeLabel"
                :aria-label="themeLabel"
                @click="cycleTheme"
              >
                <Monitor v-if="preference === 'auto'" :size="16" aria-hidden="true" />
                <Moon v-else-if="preference === 'dark'" :size="16" aria-hidden="true" />
                <Sun v-else :size="16" aria-hidden="true" />
              </button>
              <button
                v-if="session.token"
                class="mobile-user-trigger"
                type="button"
                aria-label="打开菜单与账户"
                @click="drawerOpen = true"
              >
                <span v-if="session.user?.userName" class="avatar-initial" aria-hidden="true">
                  {{ Array.from(session.user.userName)[0] }}
                </span>
                <Menu :size="16" aria-hidden="true" />
              </button>
            </div>
          </div>
        </header>

        <div class="app-layout">
          <main
            id="main-content"
            tabindex="-1"
            :class="{ 'has-mobile-tabbar': Boolean(session.token && isMobile) }"
          >
            <p v-if="offline" class="banner-status" role="status">
              <WifiOff :size="16" aria-hidden="true" />
              <span>网络连接已断开。</span>
            </p>
            <p v-if="notice" class="banner-status" role="status">{{ notice }}</p>
            <section v-if="failedPath" class="recovery" role="alert">
              <h2>目标页面加载失败</h2>
              <div class="filter-actions">
                <NButton type="primary" @click="retry">重试导航</NButton>
                <NButton @click="reload">刷新并打开目标页面</NButton>
              </div>
              <p>已保存的登录状态与代码草稿将在刷新后自动恢复。</p>
            </section>
            <section
              v-if="route.meta.admin && session.token && !session.isAdmin"
              class="page-state-shell"
            >
              <div class="page-state">
                <div class="page-state-icon">
                  <ShieldCheck :size="26" aria-hidden="true" />
                </div>
                <h1>没有管理权限</h1>
                <p>当前账号不具备管理员权限，无法访问后台管理页面。</p>
                <RouterLink v-slot="{ href, navigate }" to="/questions" custom>
                  <NButton tag="a" :href="href" type="primary" @click="navigate">返回题库</NButton>
                </RouterLink>
              </div>
            </section>
            <PageErrorBoundary v-else-if="!route.meta.protected || session.token" :key="route.path">
              <RouterView />
            </PageErrorBoundary>
          </main>
        </div>

        <nav v-if="session.token && isMobile" class="mobile-tabbar" aria-label="站点导航">
          <RouterLink
            v-for="item in navigation"
            :key="item.to"
            :to="item.to"
            class="mobile-tabbar-item"
            :class="{ 'nav-current': isCurrent(item.to, item.alias) }"
          >
            <component :is="item.icon" :size="20" aria-hidden="true" />
            <span>{{ item.label }}</span>
          </RouterLink>
          <button
            v-if="session.isAdmin"
            type="button"
            class="mobile-tabbar-item"
            :class="{ 'is-active': isAdminRoute || drawerOpen }"
            @click="drawerOpen = true"
          >
            <ShieldCheck :size="20" aria-hidden="true" />
            <span>管理</span>
          </button>
        </nav>

        <NDrawer v-model:show="drawerOpen" placement="right" :width="288">
          <NDrawerContent title="导航与账户" closable>
            <div v-if="session.user" class="mobile-drawer-account">
              <span class="avatar-initial" aria-hidden="true">
                {{ Array.from(session.user.userName)[0] }}
              </span>
              <div style="min-width: 0; flex: 1">
                <div style="font-weight: 700; overflow: hidden; text-overflow: ellipsis">
                  {{ session.user.userName }}
                </div>
                <NTag
                  size="small"
                  round
                  :bordered="false"
                  :type="session.isAdmin ? 'info' : 'default'"
                >
                  {{ session.isAdmin ? '管理员' : '普通用户' }}
                </NTag>
              </div>
            </div>

            <div class="mobile-drawer-section-title">常用功能</div>
            <div class="mobile-drawer-links">
              <RouterLink
                v-for="item in navigation"
                :key="item.to"
                :to="item.to"
                class="mobile-drawer-link"
                :class="{ 'nav-current': isCurrent(item.to, item.alias) }"
              >
                <component :is="item.icon" :size="18" aria-hidden="true" />
                <span>{{ item.label }}</span>
              </RouterLink>
            </div>

            <template v-if="session.isAdmin">
              <div class="mobile-drawer-section-title">后台管理</div>
              <div class="mobile-drawer-links">
                <RouterLink
                  v-for="item in adminNavigation"
                  :key="item.to"
                  :to="item.to"
                  class="mobile-drawer-link"
                  :class="{ 'nav-current': isCurrent(item.to) }"
                >
                  <component :is="item.icon" :size="18" aria-hidden="true" />
                  <span>{{ item.label }}</span>
                </RouterLink>
              </div>
            </template>

            <div style="margin-top: 24px; display: grid; gap: 10px">
              <NButton block secondary @click="cycleTheme">
                {{ themeLabel }}
              </NButton>
              <NButton block type="error" secondary @click="signOut">
                <template #icon>
                  <LogOut :size="16" aria-hidden="true" />
                </template>
                退出登录
              </NButton>
            </div>
          </NDrawerContent>
        </NDrawer>
      </NDialogProvider>
    </NMessageProvider>
  </NConfigProvider>
</template>
