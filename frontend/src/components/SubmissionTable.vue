<script setup lang="ts">
import { h } from 'vue'
import { RouterLink } from 'vue-router'
import { NDataTable, NEmpty, NSkeleton, NTag, type DataTableColumns } from 'naive-ui'
import { ArrowRight } from '@lucide/vue'
import type { listMySubmissions } from '../api/judge'
import { useResponsive } from '../composables/useResponsive'
import { formatShanghaiDateTime } from '../utils/datetime'
import { languages } from '../utils/languages'
import JudgeStatusBadge from './JudgeStatusBadge.vue'

type Row = Awaited<ReturnType<typeof listMySubmissions>>['records'][number]
defineProps<{ rows: Row[]; loading: boolean }>()
const { isMobile } = useResponsive()

const columns: DataTableColumns<Row> = [
  {
    title: '提交编号',
    key: 'submitId',
    className: 'record-id',
    width: 195,
    render: ({ submitId }) =>
      h(RouterLink, { to: `/submissions/${submitId}`, class: 'table-title' }, () => submitId),
  },
  {
    title: '题号',
    key: 'questionId',
    width: 185,
    className: 'record-id',
    render: ({ questionId }) =>
      h(
        RouterLink,
        { to: `/questions/${questionId}`, class: 'table-link-muted' },
        () => questionId,
      ),
  },
  {
    title: '语言',
    key: 'language',
    width: 110,
    render: ({ language }) =>
      h(NTag, { size: 'small', bordered: true }, () => languages[language].label),
  },
  {
    title: '判题结果',
    key: 'status',
    width: 150,
    render: ({ status }) => h(JudgeStatusBadge, { status }),
  },
  {
    title: '提交时间（上海）',
    key: 'createdAt',
    width: 195,
    render: ({ createdAt }) => formatShanghaiDateTime(createdAt),
  },
]
</script>

<template>
  <NDataTable
    v-if="!isMobile"
    :bordered="false"
    :data="rows"
    :columns="columns"
    :loading="loading"
    :row-key="(row) => row.submitId"
    :scroll-x="760"
  >
    <template #empty>
      <NEmpty description="暂无提交" />
    </template>
  </NDataTable>

  <div v-else class="mobile-card-list">
    <template v-if="loading">
      <div v-for="n in 4" :key="n" class="mobile-card">
        <NSkeleton text style="width: 55%" />
        <NSkeleton text style="width: 90%" :repeat="2" />
      </div>
    </template>
    <div v-else-if="!rows.length" class="mobile-empty">
      <NEmpty description="暂无提交" />
    </div>
    <article v-for="row in rows" v-else :key="row.submitId" class="mobile-card">
      <div class="mobile-card-top">
        <RouterLink :to="`/submissions/${row.submitId}`" class="record-id table-title">
          {{ row.submitId }}
        </RouterLink>
        <JudgeStatusBadge :status="row.status" />
      </div>
      <div class="mobile-card-meta">
        <div class="mobile-card-meta-item">
          <span class="mobile-card-meta-label">题号</span>
          <RouterLink
            :to="`/questions/${row.questionId}`"
            class="mobile-card-meta-value record-id"
            style="text-decoration: none"
          >
            {{ row.questionId }}
          </RouterLink>
        </div>
        <div class="mobile-card-meta-item">
          <span class="mobile-card-meta-label">编程语言</span>
          <span class="mobile-card-meta-value">{{ languages[row.language].label }}</span>
        </div>
      </div>
      <div class="mobile-card-footer">
        <span>{{ formatShanghaiDateTime(row.createdAt) }}（上海）</span>
        <RouterLink :to="`/submissions/${row.submitId}`" class="mobile-detail-link">
          <span>详情</span>
          <ArrowRight :size="14" aria-hidden="true" />
        </RouterLink>
      </div>
    </article>
  </div>
</template>

<style scoped>
:deep(.table-link-muted) {
  color: var(--oj-muted);
  text-decoration: none;
}

:deep(.table-link-muted:hover) {
  color: var(--oj-link);
  text-decoration: underline;
}

.mobile-detail-link {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  font-weight: 650;
  text-decoration: none;
}
</style>
