<script setup lang="ts">
import { computed, h, ref, watch } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import {
  NButton,
  NDataTable,
  NEmpty,
  NPagination,
  NSkeleton,
  NTag,
  type DataTableColumns,
} from 'naive-ui'
import { ArrowRight } from '@lucide/vue'
import { listUsers } from '../../api/auth'
import { useResponsive } from '../../composables/useResponsive'
import { queryPage } from '../../router/listQuery'

type UserPage = Awaited<ReturnType<typeof listUsers>>
type Row = UserPage['records'][number]
const route = useRoute()
const router = useRouter()
const { isMobile } = useResponsive()
const current = computed(() => queryPage(route.query.current))
const page = ref<UserPage>()
const error = ref('')
const loading = ref(true)
const attempt = ref(0)

const columns: DataTableColumns<Row> = [
  { title: '用户编号', key: 'userId', width: 185, className: 'record-id' },
  { title: '账号', key: 'userAccount', className: 'record-id' },
  {
    title: '昵称',
    key: 'userName',
    render: (row) =>
      h(RouterLink, { to: `/users/${row.userId}`, class: 'table-title' }, () => row.userName),
  },
  {
    title: '角色',
    key: 'role',
    width: 110,
    render: ({ role }) =>
      h(
        NTag,
        {
          size: 'small',
          round: true,
          bordered: false,
          type: role === 'admin' ? 'info' : 'default',
        },
        () => (role === 'admin' ? '管理员' : '用户'),
      ),
  },
]

function changePage(value: number) {
  void router.push({ query: { current: value > 1 ? String(value) : undefined } })
}

watch(
  [current, attempt],
  async ([index], _, onCleanup) => {
    const controller = new AbortController()
    onCleanup(() => controller.abort())
    loading.value = true
    error.value = ''
    try {
      const result = await listUsers(index, controller.signal)
      if (!controller.signal.aborted) page.value = result
    } catch (cause) {
      if (!controller.signal.aborted) {
        page.value = undefined
        error.value = cause instanceof Error ? cause.message : '查询失败'
      }
    } finally {
      if (!controller.signal.aborted) loading.value = false
    }
  },
  { immediate: true },
)
</script>

<template>
  <div class="list-heading">
    <div>
      <h1>用户管理</h1>
      <p class="list-heading-subtitle">查看平台注册用户、系统账号与权限角色分布</p>
    </div>
    <span v-if="page && !loading && !error" class="result-count">共 {{ page.total }} 位用户</span>
  </div>

  <div class="table-panel">
    <p v-if="error" role="alert">{{ error }} <NButton @click="attempt++">重试</NButton></p>

    <NDataTable
      v-if="!isMobile"
      :bordered="false"
      :loading="loading"
      :columns="columns"
      :data="!loading && page ? page.records : []"
      :row-key="(row) => row.userId"
      :scroll-x="560"
    >
      <template #empty>
        <NEmpty description="暂无用户" />
      </template>
    </NDataTable>

    <div v-else class="mobile-card-list">
      <template v-if="loading">
        <div v-for="n in 4" :key="n" class="mobile-card">
          <NSkeleton text style="width: 50%" />
          <NSkeleton text style="width: 85%" :repeat="2" />
        </div>
      </template>
      <div v-else-if="!page?.records?.length" class="mobile-empty">
        <NEmpty description="暂无用户" />
      </div>
      <article v-for="row in page?.records ?? []" v-else :key="row.userId" class="mobile-card">
        <div class="mobile-card-top">
          <div style="display: flex; align-items: center; gap: 8px; min-width: 0">
            <span class="avatar-initial" aria-hidden="true">{{ Array.from(row.userName)[0] }}</span>
            <RouterLink :to="`/users/${row.userId}`" class="mobile-card-title">
              {{ row.userName }}
            </RouterLink>
          </div>
          <NTag
            size="small"
            round
            :bordered="false"
            :type="row.role === 'admin' ? 'info' : 'default'"
          >
            {{ row.role === 'admin' ? '管理员' : '用户' }}
          </NTag>
        </div>
        <div class="mobile-card-meta">
          <div class="mobile-card-meta-item">
            <span class="mobile-card-meta-label">账号</span>
            <span class="mobile-card-meta-value record-id">{{ row.userAccount }}</span>
          </div>
          <div class="mobile-card-meta-item">
            <span class="mobile-card-meta-label">用户编号</span>
            <span class="mobile-card-meta-value record-id">{{ row.userId }}</span>
          </div>
        </div>
        <div class="mobile-card-footer">
          <span>公开主页</span>
          <RouterLink :to="`/users/${row.userId}`" class="mobile-user-link">
            <span>查看主页</span>
            <ArrowRight :size="14" aria-hidden="true" />
          </RouterLink>
        </div>
      </article>
    </div>

    <NPagination
      v-if="page && page.total > page.pageSize"
      :page="current"
      :item-count="page.total"
      :page-size="page.pageSize"
      :page-slot="isMobile ? 5 : 9"
      :disabled="loading"
      @update:page="changePage"
    />
  </div>
</template>

<style scoped>
.mobile-user-link {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  font-weight: 650;
  text-decoration: none;
}
</style>
