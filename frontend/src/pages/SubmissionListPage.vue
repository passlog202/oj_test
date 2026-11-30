<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { NButton, NInput, NPagination, NSelect } from 'naive-ui'
import { Hash, RotateCcw, Search } from '@lucide/vue'
import { listAllSubmissions, listMySubmissions, type SubmissionFilters } from '../api/judge'
import { id } from '../api/client'
import SubmissionTable from '../components/SubmissionTable.vue'
import { useResponsive } from '../composables/useResponsive'
import { queryPage, queryText } from '../router/listQuery'
import { statusLabels } from '../utils/status'

const props = defineProps<{ all?: boolean }>()
const route = useRoute()
const router = useRouter()
const { isMobile } = useResponsive()

const current = computed(() => queryPage(route.query.current))
const attempt = ref(0)
const error = ref('')
const loading = ref(true)
const page = ref<Awaited<ReturnType<typeof listMySubmissions>>>()
const questionId = ref('')
const status = ref<NonNullable<SubmissionFilters['status']> | null>(null)
const filterError = ref('')

const statusOptions = Object.entries(statusLabels).map(([value, label]) => ({ value, label }))
const quickStatuses: Array<NonNullable<SubmissionFilters['status']>> = [
  'ACCEPTED',
  'WRONG_ANSWER',
  'PENDING',
  'JUDGING',
  'COMPILE_ERROR',
  'RUNTIME_ERROR',
  'TIME_LIMIT_EXCEEDED',
]

function isStatus(value: string): value is NonNullable<SubmissionFilters['status']> {
  return Object.hasOwn(statusLabels, value)
}

const filters = computed<SubmissionFilters>(() => {
  const requested = queryText(route.query.questionId)
  const selected = queryText(route.query.status)
  return {
    questionId: id.safeParse(requested).data,
    status: isStatus(selected) ? selected : undefined,
  }
})

watch(
  filters,
  (value) => {
    questionId.value = value.questionId ?? ''
    status.value = value.status ?? null
    filterError.value = ''
  },
  { immediate: true },
)

function search() {
  const value = questionId.value.trim()
  filterError.value = ''
  if (value && !id.safeParse(value).success) {
    filterError.value = '请输入有效的题号。'
    return
  }
  void router.push({
    query: {
      ...route.query,
      current: undefined,
      questionId: value || undefined,
      status: status.value ?? undefined,
    },
  })
}

function pickStatus(next: NonNullable<SubmissionFilters['status']> | null) {
  status.value = next
  search()
}

function changePage(pageNum: number) {
  void router.push({
    query: { ...route.query, current: pageNum > 1 ? String(pageNum) : undefined },
  })
}

function reset() {
  questionId.value = ''
  status.value = null
  search()
}

watch(
  [current, attempt, filters],
  async ([index, , applied], _, onCleanup) => {
    const controller = new AbortController()
    onCleanup(() => controller.abort())
    loading.value = true
    error.value = ''
    try {
      const list = props.all ? listAllSubmissions : listMySubmissions
      const result = await list(index, controller.signal, applied)
      if (!controller.signal.aborted) page.value = result
    } catch (e) {
      if (!controller.signal.aborted) {
        page.value = undefined
        error.value = e instanceof Error ? e.message : '查询失败'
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
      <h1>{{ all ? '全站提交' : '我的提交' }}</h1>
      <p class="list-heading-subtitle">
        {{ all ? '查看所有用户的判题队列与执行记录' : '按题号或状态检索你的代码提交记录' }}
      </p>
    </div>
    <span v-if="page && !loading && !error" class="result-count">共 {{ page.total }} 条</span>
  </div>

  <div class="table-panel">
    <div class="quick-chips" role="group" aria-label="快捷状态筛选">
      <span class="quick-chips-label">状态</span>
      <button
        type="button"
        class="chip-btn"
        :class="{ 'is-active': !filters.status }"
        @click="pickStatus(null)"
      >
        全部
      </button>
      <button
        v-for="key in quickStatuses"
        :key="key"
        type="button"
        class="chip-btn"
        :class="{ 'is-active': filters.status === key }"
        @click="pickStatus(key)"
      >
        {{ statusLabels[key] }}
      </button>
    </div>

    <form class="list-filters" aria-label="筛选条件" @submit.prevent="search">
      <div class="filter-field">
        <label for="filter-question-id">题号</label>
        <NInput
          v-model:value="questionId"
          clearable
          placeholder="输入数字题号"
          :input-props="{ id: 'filter-question-id', inputmode: 'numeric' }"
        >
          <template #prefix>
            <Hash :size="15" aria-hidden="true" />
          </template>
        </NInput>
      </div>
      <div class="filter-field">
        <span id="filter-status">判题状态</span>
        <NSelect
          v-model:value="status"
          :options="statusOptions"
          aria-labelledby="filter-status"
          placeholder="全部状态"
          clearable
        />
      </div>
      <div class="filter-actions">
        <NButton attr-type="submit" type="primary">
          <template #icon>
            <Search :size="15" aria-hidden="true" />
          </template>
          搜索
        </NButton>
        <NButton @click="reset">
          <template #icon>
            <RotateCcw :size="15" aria-hidden="true" />
          </template>
          重置
        </NButton>
      </div>
    </form>

    <p v-if="filterError" role="alert">{{ filterError }}</p>
    <p v-if="error" role="alert">{{ error }} <NButton @click="attempt++">重试</NButton></p>

    <SubmissionTable :rows="!loading && page ? page.records : []" :loading="loading" />

    <NPagination
      v-if="page && page.total > 20"
      :page="current"
      :page-size="20"
      :item-count="page.total"
      :page-slot="isMobile ? 5 : 9"
      :disabled="loading"
      @update:page="changePage"
    />
  </div>
</template>
