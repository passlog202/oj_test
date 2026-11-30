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
import { ArrowRight, Plus } from '@lucide/vue'
import { listDrafts, publicationLabels } from '../../api/admin'
import { useResponsive } from '../../composables/useResponsive'
import { queryPage } from '../../router/listQuery'

type Row = Awaited<ReturnType<typeof listDrafts>>['records'][number]
const route = useRoute()
const router = useRouter()
const { isMobile } = useResponsive()
const current = computed(() => queryPage(route.query.current))
const page = ref<Awaited<ReturnType<typeof listDrafts>>>()
const error = ref('')
const loading = ref(false)
const attempt = ref(0)

const statusTagType = {
  DRAFT: 'warning',
  PUBLISHED: 'success',
  OFFLINE: 'error',
} as const

const columns: DataTableColumns<Row> = [
  { title: '题号', key: 'questionId', width: 175, className: 'record-id' },
  {
    title: '标题',
    key: 'title',
    render: (row) =>
      h(
        RouterLink,
        { to: `/admin/questions/${row.questionId}/draft`, class: 'table-title' },
        () => row.title,
      ),
  },
  {
    title: '发布状态',
    key: 'publicationStatus',
    width: 110,
    render: (row) =>
      h(
        NTag,
        { size: 'small', round: true, bordered: false, type: statusTagType[row.publicationStatus] },
        () => publicationLabels[row.publicationStatus],
      ),
  },
  { title: '草稿版本', key: 'draftVersion', width: 95, className: 'record-id' },
  { title: '发布版本', key: 'publicationVersion', width: 95, className: 'record-id' },
  {
    title: '发布快照',
    key: 'publishedRevisionId',
    className: 'record-id',
    render: (row) => row.publishedRevisionId ?? '—',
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
      const result = await listDrafts(index, controller.signal)
      if (!controller.signal.aborted) page.value = result
    } catch (cause) {
      if (!controller.signal.aborted)
        error.value = cause instanceof Error ? cause.message : '查询失败'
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
      <h1>题目管理</h1>
      <p class="list-heading-subtitle">管理题目草稿、测试用例、发布状态与下架版本</p>
    </div>
    <div class="admin-head-actions">
      <span v-if="page && !loading && !error" class="result-count">共 {{ page.total }} 题</span>
      <RouterLink v-slot="{ href, navigate }" to="/admin/questions/new" custom>
        <NButton tag="a" :href="href" type="primary" @click="navigate">
          <template #icon>
            <Plus :size="16" aria-hidden="true" />
          </template>
          新建题目
        </NButton>
      </RouterLink>
    </div>
  </div>

  <div class="table-panel">
    <p v-if="error" role="alert">{{ error }} <NButton @click="attempt++">重试</NButton></p>

    <NDataTable
      v-if="!isMobile"
      :bordered="false"
      :loading="loading"
      :columns="columns"
      :data="page?.records ?? []"
      :row-key="(row) => row.questionId"
      :scroll-x="760"
    >
      <template #empty>
        <NEmpty description="暂无题目" />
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
        <NEmpty description="暂无题目" />
      </div>
      <article v-for="row in page?.records ?? []" v-else :key="row.questionId" class="mobile-card">
        <div class="mobile-card-top">
          <span class="record-id" style="color: var(--oj-muted)">#{{ row.questionId }}</span>
          <NTag size="small" round :bordered="false" :type="statusTagType[row.publicationStatus]">
            {{ publicationLabels[row.publicationStatus] }}
          </NTag>
        </div>
        <RouterLink :to="`/admin/questions/${row.questionId}/draft`" class="mobile-card-title">
          {{ row.title }}
        </RouterLink>
        <div class="mobile-card-meta">
          <div class="mobile-card-meta-item">
            <span class="mobile-card-meta-label">草稿 / 发布版本</span>
            <span class="mobile-card-meta-value record-id">
              v{{ row.draftVersion }} / v{{ row.publicationVersion }}
            </span>
          </div>
          <div class="mobile-card-meta-item">
            <span class="mobile-card-meta-label">发布快照</span>
            <span class="mobile-card-meta-value record-id">
              {{ row.publishedRevisionId ?? '—' }}
            </span>
          </div>
        </div>
        <div class="mobile-card-footer">
          <span>草稿与用例配置</span>
          <RouterLink :to="`/admin/questions/${row.questionId}/draft`" class="mobile-edit-link">
            <span>编辑</span>
            <ArrowRight :size="14" aria-hidden="true" />
          </RouterLink>
        </div>
      </article>
    </div>

    <NPagination
      v-if="page && page.total > 20"
      :page="current"
      :item-count="page.total"
      :page-size="20"
      :page-slot="isMobile ? 5 : 9"
      :disabled="loading"
      @update:page="changePage"
    />
  </div>
</template>

<style scoped>
.admin-head-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
}

.mobile-edit-link {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  font-weight: 650;
  text-decoration: none;
}
</style>
