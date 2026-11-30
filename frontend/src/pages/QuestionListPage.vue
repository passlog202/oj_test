<script setup lang="ts">
import { computed, h, onBeforeUnmount, onMounted, reactive, ref, watch, watchEffect } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import {
  NButton,
  NDataTable,
  NDrawer,
  NDrawerContent,
  NEmpty,
  NInput,
  NPagination,
  NSelect,
  NSkeleton,
  type DataTableColumns,
  type DataTableSortState,
} from 'naive-ui'
import {
  ArrowRight,
  ArrowUp,
  CheckCircle2,
  Circle,
  CircleDashed,
  Compass,
  Flame,
  Plus,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Sparkles,
  Tag,
  X,
} from '@lucide/vue'
import {
  difficultyOptions,
  listAllMatchingQuestions,
  listQuestions,
  listUserQuestionProgress,
  type QuestionFilters,
  type QuestionListItem,
} from '../api/questions'
import { useResponsive } from '../composables/useResponsive'
import { queryPage, queryText } from '../router/listQuery'
import { useSessionStore } from '../stores/session'
import {
  LAST_VISITED_QUESTION_KEY,
  QUESTION_NAV_CONTEXT_KEY,
  SOURCE_CATEGORIES,
  cleanQuestionTags,
  detectQuestionSource,
  parseSmartQuery,
  splitQuestionTitle,
} from '../utils/questionMeta'

type StatusFilter = 'all' | 'solved' | 'attempted' | 'unsolved'
type SortKey =
  'default' | 'id_asc' | 'id_desc' | 'difficulty_asc' | 'difficulty_desc' | 'rate_desc' | 'rate_asc'

const statusOptions = [
  { value: 'all', label: '全部状态' },
  { value: 'unsolved', label: '未做 ○' },
  { value: 'attempted', label: '尝试过 ◐' },
  { value: 'solved', label: '已通过 ✓' },
] as const

const sortOptions = [
  { value: 'default', label: '默认排序' },
  { value: 'id_asc', label: '编号升序' },
  { value: 'id_desc', label: '编号降序' },
  { value: 'difficulty_asc', label: '难度：从易到难' },
  { value: 'difficulty_desc', label: '难度：从难到易' },
  { value: 'rate_desc', label: '通过率：从高到低' },
  { value: 'rate_asc', label: '通过率：从低到高' },
] as const

const curatedTopicTags = [
  '动态规划',
  '贪心',
  '二分',
  '数学',
  '模拟',
  '图论',
  '搜索',
  '前缀和',
  '字符串',
  '排序',
] as const

const session = useSessionStore()
const { isMobile } = useResponsive()
const route = useRoute()
const router = useRouter()

const filters = reactive<{
  title: string
  tag: string
  difficulty: 0 | 1 | 2 | null
  status: StatusFilter
  sort: SortKey
}>({
  title: '',
  tag: '',
  difficulty: null,
  status: 'all',
  sort: 'default',
})

const mobileFilterOpen = ref(false)
const showBackTop = ref(false)
const mobileSentinelRef = ref<HTMLElement>()
let intersectionObserver: IntersectionObserver | null = null

let detailPrefetched = false
function prefetchQuestionDetail() {
  if (detailPrefetched) return
  detailPrefetched = true
  void import('./QuestionDetailPage.vue').catch(() => {
    detailPrefetched = false
  })
}

const pageSize = computed(() => {
  const raw = Number(queryText(route.query.pageSize))
  return raw === 50 || raw === 100 ? raw : 20
})

const appliedStatus = computed<StatusFilter>(() => {
  const raw = queryText(route.query.status)
  return raw === 'solved' || raw === 'attempted' || raw === 'unsolved' ? raw : 'all'
})

const appliedSort = computed<SortKey>(() => {
  const raw = queryText(route.query.sort)
  return sortOptions.some((opt) => opt.value === raw) ? (raw as SortKey) : 'default'
})

const applied = computed<QuestionFilters>(() => {
  const { title, tag, difficulty } = route.query
  const level = difficultyOptions.find(({ value }) => String(value) === difficulty)
  return {
    title: queryText(title) || undefined,
    tag: queryText(tag) || undefined,
    difficulty: level?.value,
  }
})

watch(
  [applied, appliedStatus, appliedSort],
  ([value, status, sort]) => {
    Object.assign(filters, {
      title: value.title ?? '',
      tag: value.tag ?? '',
      difficulty: value.difficulty ?? null,
      status,
      sort,
    })
  },
  { immediate: true },
)

const current = computed(() => queryPage(route.query.current))
const total = ref(0)
const catalogTotal = ref(0)
const records = ref<QuestionListItem[]>([])
const mobileAccumulated = ref<QuestionListItem[]>([])
const mobileLoadedPage = ref(1)
const loadingMoreMobile = ref(false)

const solvedIds = ref<Set<string>>(new Set())
const attemptedIds = ref<Set<string>>(new Set())
const progressLoaded = ref(false)
const loading = ref(false)
const error = ref('')
const attempt = ref(0)

const lastVisited = ref<{ id: string; title: string } | null>(null)

function loadLastVisited() {
  try {
    const raw = localStorage.getItem(LAST_VISITED_QUESTION_KEY)
    if (!raw) return
    const parsed = JSON.parse(raw) as { id?: unknown; title?: unknown }
    if (typeof parsed?.id === 'string' && typeof parsed?.title === 'string') {
      lastVisited.value = { id: parsed.id, title: parsed.title }
    }
  } catch {
    lastVisited.value = null
  }
}

function saveNavContext(items: QuestionListItem[]) {
  try {
    sessionStorage.setItem(
      QUESTION_NAV_CONTEXT_KEY,
      JSON.stringify(items.map((item) => ({ id: item.questionId, title: item.title }))),
    )
  } catch {
    // Ignore sessionStorage quota issues.
  }
}

function buildQueryPatch(overrides: Record<string, string | undefined> = {}) {
  const smart = parseSmartQuery(filters.title)
  const effectiveTag = smart.tag || filters.tag.trim()
  const effectiveTitle = smart.questionId ? `#${smart.questionId}` : smart.keyword

  return {
    ...route.query,
    current: undefined,
    title: effectiveTitle || undefined,
    tag: effectiveTag || undefined,
    difficulty: filters.difficulty === null ? undefined : String(filters.difficulty),
    status: filters.status === 'all' ? undefined : filters.status,
    sort: filters.sort === 'default' ? undefined : filters.sort,
    pageSize: pageSize.value === 20 ? undefined : String(pageSize.value),
    ...overrides,
  }
}

function search() {
  mobileFilterOpen.value = false
  void router.push({ query: buildQueryPatch() })
}

function pickSourceChip(source: string | null) {
  filters.tag = source ?? ''
  search()
}

function pickStatusChip(status: StatusFilter) {
  filters.status = status
  search()
}

function clearFilter(field: 'title' | 'tag' | 'difficulty' | 'status' | 'sort') {
  if (field === 'difficulty') filters.difficulty = null
  else if (field === 'status') filters.status = 'all'
  else if (field === 'sort') filters.sort = 'default'
  else filters[field] = ''
  search()
}

function changePage(page: number) {
  void router.push({
    query: {
      ...route.query,
      current: page > 1 ? String(page) : undefined,
    },
  })
}

function changePageSize(nextSize: number) {
  void router.push({
    query: {
      ...route.query,
      current: undefined,
      pageSize: nextSize === 20 ? undefined : String(nextSize),
    },
  })
}

function reset() {
  Object.assign(filters, {
    title: '',
    tag: '',
    difficulty: null,
    status: 'all',
    sort: 'default',
  })
  search()
}

function handleTableSort(sorter: DataTableSortState | DataTableSortState[] | null) {
  const state = Array.isArray(sorter) ? sorter[0] : sorter
  if (!state || !state.order) {
    filters.sort = 'default'
    search()
    return
  }
  const asc = state.order === 'ascend'
  if (state.columnKey === 'questionId') {
    filters.sort = asc ? 'id_asc' : 'id_desc'
  } else if (state.columnKey === 'detail') {
    filters.sort = asc ? 'difficulty_asc' : 'difficulty_desc'
  } else if (state.columnKey === 'passRate') {
    filters.sort = asc ? 'rate_asc' : 'rate_desc'
  }
  search()
}

function userStatusOf(questionId: string): 'solved' | 'attempted' | 'unsolved' {
  if (solvedIds.value.has(questionId)) return 'solved'
  if (attemptedIds.value.has(questionId)) return 'attempted'
  return 'unsolved'
}

function passRateValue(row: QuestionListItem): number {
  return row.submitNum > 0 ? row.acceptedNum / row.submitNum : -1
}

function passRateInfo(acceptedNum: number, submitNum: number) {
  if (!submitNum) return { text: '暂无', percent: 0, empty: true }
  const percent = Math.max(0, Math.min(100, (acceptedNum / submitNum) * 100))
  return { text: `${percent.toFixed(1)}%`, percent, empty: false }
}

const difficultyToneClass = {
  简单: 'is-easy',
  中等: 'is-medium',
  困难: 'is-hard',
} as const

function renderStatusIcon(questionId: string, size = 16) {
  const state = userStatusOf(questionId)
  if (state === 'solved') {
    return h(
      'span',
      { class: 'status-badge is-solved', title: '已通过', role: 'img', 'aria-label': '已通过' },
      [h(CheckCircle2, { size, strokeWidth: 2.3, 'aria-hidden': 'true' })],
    )
  }
  if (state === 'attempted') {
    return h(
      'span',
      {
        class: 'status-badge is-attempted',
        title: '尝试过（未通过）',
        role: 'img',
        'aria-label': '尝试过',
      },
      [h(CircleDashed, { size, strokeWidth: 2.2, 'aria-hidden': 'true' })],
    )
  }
  return h(
    'span',
    { class: 'status-badge is-unsolved', title: '未做', role: 'img', 'aria-label': '未做' },
    [h(Circle, { size: size - 1, strokeWidth: 1.8, 'aria-hidden': 'true' })],
  )
}

const columns = computed<DataTableColumns<QuestionListItem>>(() => [
  {
    title: '状态',
    key: 'solved',
    width: 62,
    align: 'center',
    render: (row) => renderStatusIcon(row.questionId, 16),
  },
  {
    title: '编号',
    key: 'questionId',
    width: 96,
    className: 'record-id question-id',
    sorter: true,
    sortOrder:
      appliedSort.value === 'id_asc'
        ? 'ascend'
        : appliedSort.value === 'id_desc'
          ? 'descend'
          : false,
    render: ({ questionId }) => `#${questionId}`,
  },
  {
    title: '题目',
    key: 'title',
    minWidth: 250,
    render: (row) => {
      const parsed = splitQuestionTitle(row.title)
      const source = detectQuestionSource(row.title, row.tags)
      const subText = parsed.code || source
      return h(
        RouterLink,
        {
          to: `/questions/${row.questionId}`,
          'aria-label': row.title,
          class: 'table-title q-title-cell',
          onMouseenter: prefetchQuestionDetail,
          onFocus: prefetchQuestionDetail,
        },
        () => [
          h('span', { class: 'q-title-name' }, parsed.name),
          subText ? h('span', { class: 'problem-code' }, subText) : null,
        ],
      )
    },
  },
  {
    title: '难度',
    key: 'detail',
    width: 108,
    sorter: true,
    sortOrder:
      appliedSort.value === 'difficulty_asc'
        ? 'ascend'
        : appliedSort.value === 'difficulty_desc'
          ? 'descend'
          : false,
    render: ({ detail }) =>
      h('span', { class: ['difficulty-pill', difficultyToneClass[detail]] }, [
        h('span', { class: 'difficulty-dot', 'aria-hidden': 'true' }),
        h('span', detail),
      ]),
  },
  {
    title: '标签',
    key: 'tags',
    minWidth: 176,
    render: ({ tags }) => {
      const cleaned = cleanQuestionTags(tags)
      if (!cleaned.length) {
        return h('span', { class: 'tags-empty-dash' }, '—')
      }
      const visible = cleaned.slice(0, 2)
      const extraCount = cleaned.length - visible.length
      return h('div', { class: 'topic-list' }, [
        ...visible.map((tag) =>
          h(
            RouterLink,
            {
              to: { query: { ...route.query, tag, current: undefined } },
              class: 'topic-link',
            },
            () => tag,
          ),
        ),
        extraCount > 0
          ? h('span', { class: 'topic-more', title: cleaned.slice(2).join('、') }, `+${extraCount}`)
          : null,
      ])
    },
  },
  {
    title: '通过率',
    key: 'passRate',
    width: 120,
    align: 'right',
    sorter: true,
    sortOrder:
      appliedSort.value === 'rate_asc'
        ? 'ascend'
        : appliedSort.value === 'rate_desc'
          ? 'descend'
          : false,
    render: ({ acceptedNum, submitNum }) => {
      const rate = passRateInfo(acceptedNum, submitNum)
      if (rate.empty) {
        return h('span', { class: 'pass-rate-empty', title: '暂无提交记录' }, '暂无')
      }
      return h(
        'div',
        {
          class: 'pass-rate-cell',
          title: `通过 ${acceptedNum} / 提交 ${submitNum}`,
        },
        [
          h('span', { class: 'pass-rate-text' }, rate.text),
          h('span', { class: 'pass-rate-track', 'aria-hidden': 'true' }, [
            h('span', {
              class: 'pass-rate-fill',
              style: { width: `${rate.percent}%` },
            }),
          ]),
        ],
      )
    },
  },
])

const needsClientProcessing = computed(() => {
  const rawTitle = applied.value.title ?? ''
  return (
    appliedStatus.value !== 'all' ||
    appliedSort.value !== 'default' ||
    /^#\d+$/.test(rawTitle.trim())
  )
})

function sortAndFilterRecords(all: QuestionListItem[]): QuestionListItem[] {
  let list = [...all]
  const rawTitle = (applied.value.title ?? '').trim()
  const idLookup = /^#(\d+)$/.exec(rawTitle)
  if (idLookup?.[1]) {
    list = list.filter((item) => item.questionId === idLookup[1])
  }

  if (appliedStatus.value !== 'all') {
    list = list.filter((item) => userStatusOf(item.questionId) === appliedStatus.value)
  }

  const sortMode = appliedSort.value
  if (sortMode !== 'default') {
    list.sort((a, b) => {
      if (sortMode === 'id_asc') return Number(a.questionId) - Number(b.questionId)
      if (sortMode === 'id_desc') return Number(b.questionId) - Number(a.questionId)
      if (sortMode === 'difficulty_asc')
        return a.difficulty - b.difficulty || Number(a.questionId) - Number(b.questionId)
      if (sortMode === 'difficulty_desc')
        return b.difficulty - a.difficulty || Number(a.questionId) - Number(b.questionId)
      if (sortMode === 'rate_desc') return passRateValue(b) - passRateValue(a)
      if (sortMode === 'rate_asc') {
        const ra = passRateValue(a) < 0 ? Number.POSITIVE_INFINITY : passRateValue(a)
        const rb = passRateValue(b) < 0 ? Number.POSITIVE_INFINITY : passRateValue(b)
        return ra - rb
      }
      return 0
    })
  }
  return list
}

watchEffect((onCleanup) => {
  const controller = new AbortController()
  onCleanup(() => controller.abort())
  const page = current.value
  const size = pageSize.value
  const backendFilters: QuestionFilters = {
    ...applied.value,
    title: /^#\d+$/.test(applied.value.title ?? '') ? undefined : applied.value.title,
  }
  // Re-evaluate when user progress finishes loading if status filter is active
  if (appliedStatus.value !== 'all') void progressLoaded.value
  void attempt.value

  loading.value = true
  error.value = ''

  const task = needsClientProcessing.value
    ? listAllMatchingQuestions(controller.signal, backendFilters).then((all) => {
        const processed = sortAndFilterRecords(all)
        const start = (page - 1) * size
        return {
          total: processed.length,
          records: processed.slice(start, start + size),
          navItems: processed.slice(0, 200),
        }
      })
    : listQuestions(page, controller.signal, backendFilters, size).then((data) => ({
        total: data.total,
        records: data.records,
        navItems: data.records,
      }))

  task
    .then((data) => {
      if (controller.signal.aborted) return
      records.value = data.records
      total.value = data.total
      if (!applied.value.title && !applied.value.tag && applied.value.difficulty === undefined) {
        if (appliedStatus.value === 'all') catalogTotal.value = data.total
      }
      mobileAccumulated.value = data.records
      mobileLoadedPage.value = page
      saveNavContext(data.navItems)
    })
    .catch((e) => {
      if (!controller.signal.aborted) error.value = e instanceof Error ? e.message : '查询失败'
    })
    .finally(() => {
      if (!controller.signal.aborted) loading.value = false
    })
})

watchEffect((onCleanup) => {
  if (!session.token) {
    solvedIds.value = new Set()
    attemptedIds.value = new Set()
    progressLoaded.value = false
    return
  }
  const controller = new AbortController()
  onCleanup(() => controller.abort())
  void listUserQuestionProgress(controller.signal).then((progress) => {
    if (!controller.signal.aborted) {
      solvedIds.value = progress.solvedIds
      attemptedIds.value = progress.attemptedIds
      progressLoaded.value = true
    }
  })
})

const hasMoreMobile = computed(
  () =>
    isMobile.value &&
    !loading.value &&
    !error.value &&
    current.value === 1 &&
    mobileAccumulated.value.length < total.value,
)

async function loadMoreMobile() {
  if (!hasMoreMobile.value || loadingMoreMobile.value) return
  loadingMoreMobile.value = true
  const nextPage = mobileLoadedPage.value + 1
  const controller = new AbortController()
  try {
    const backendFilters: QuestionFilters = {
      ...applied.value,
      title: /^#\d+$/.test(applied.value.title ?? '') ? undefined : applied.value.title,
    }
    if (needsClientProcessing.value) {
      const all = await listAllMatchingQuestions(controller.signal, backendFilters)
      const processed = sortAndFilterRecords(all)
      const slice = processed.slice((nextPage - 1) * pageSize.value, nextPage * pageSize.value)
      mobileAccumulated.value = [...mobileAccumulated.value, ...slice]
      mobileLoadedPage.value = nextPage
      saveNavContext(mobileAccumulated.value)
    } else {
      const nextData = await listQuestions(
        nextPage,
        controller.signal,
        backendFilters,
        pageSize.value,
      )
      const existingIds = new Set(mobileAccumulated.value.map((r) => r.questionId))
      const appended = nextData.records.filter((r) => !existingIds.has(r.questionId))
      mobileAccumulated.value = [...mobileAccumulated.value, ...appended]
      mobileLoadedPage.value = nextPage
      saveNavContext(mobileAccumulated.value)
    }
  } catch {
    // Allow manual retry via button if auto load fails.
  } finally {
    loadingMoreMobile.value = false
  }
}

const mobileDisplayRecords = computed(() =>
  current.value === 1 ? mobileAccumulated.value : records.value,
)

const popularTags = computed(() => {
  const counts = new Map<string, number>()
  for (const row of records.value) {
    for (const tag of cleanQuestionTags(row.tags)) {
      counts.set(tag, (counts.get(tag) ?? 0) + 1)
    }
  }
  const dynamic = [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([tag]) => tag)
  const merged = new Set<string>([...dynamic, ...curatedTopicTags])
  return [...merged].slice(0, 10)
})

const effectiveCatalogCount = computed(() =>
  Math.max(catalogTotal.value, total.value, solvedIds.value.size),
)
const progressPercent = computed(() => {
  if (!effectiveCatalogCount.value) return 0
  return Math.min(100, Math.round((solvedIds.value.size / effectiveCatalogCount.value) * 100))
})
const ringCircumference = 2 * Math.PI * 34
const ringDashOffset = computed(() => ringCircumference * (1 - progressPercent.value / 100))

const recommendedContinue = computed(() => {
  if (lastVisited.value) {
    const parsed = splitQuestionTitle(lastVisited.value.title)
    return {
      id: lastVisited.value.id,
      name: parsed.name,
      code: parsed.code,
      isResume: true,
    }
  }
  const firstUnsolved =
    records.value.find((r) => !solvedIds.value.has(r.questionId)) ?? records.value[0]
  if (!firstUnsolved) return null
  const parsed = splitQuestionTitle(firstUnsolved.title)
  return {
    id: firstUnsolved.questionId,
    name: parsed.name,
    code: parsed.code,
    isResume: false,
  }
})

const activeFilterCount = computed(() => {
  let count = 0
  if (applied.value.title) count++
  if (applied.value.tag) count++
  if (applied.value.difficulty !== undefined) count++
  if (appliedStatus.value !== 'all') count++
  if (appliedSort.value !== 'default') count++
  return count
})

function handleGlobalKeydown(event: KeyboardEvent) {
  if (event.key === '/' && !event.ctrlKey && !event.metaKey && !event.altKey) {
    const active = document.activeElement
    const tagName = active?.tagName.toLowerCase()
    if (
      tagName === 'input' ||
      tagName === 'textarea' ||
      tagName === 'select' ||
      (active instanceof HTMLElement && active.isContentEditable)
    ) {
      return
    }
    event.preventDefault()
    document.getElementById('filter-title')?.focus()
  } else if (event.key === 'Escape' && document.activeElement?.id === 'filter-title') {
    if (filters.title) {
      filters.title = ''
    } else {
      ;(document.activeElement as HTMLElement).blur()
    }
  }
}

function handleScroll() {
  showBackTop.value = window.scrollY > 420
}

function scrollToTop() {
  window.scrollTo({ top: 0, behavior: 'smooth' })
}

watch(mobileSentinelRef, (el) => {
  intersectionObserver?.disconnect()
  if (!el || typeof IntersectionObserver === 'undefined') return
  intersectionObserver = new IntersectionObserver(
    (entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        void loadMoreMobile()
      }
    },
    { rootMargin: '220px 0px' },
  )
  intersectionObserver.observe(el)
})

onMounted(() => {
  loadLastVisited()
  window.addEventListener('keydown', handleGlobalKeydown)
  window.addEventListener('scroll', handleScroll, { passive: true })
})

onBeforeUnmount(() => {
  intersectionObserver?.disconnect()
  window.removeEventListener('keydown', handleGlobalKeydown)
  window.removeEventListener('scroll', handleScroll)
})
</script>

<template>
  <div class="list-heading">
    <div>
      <div class="list-heading-title-row">
        <h1>题库</h1>
        <span v-if="!loading && !error" class="title-count-pill">共 {{ total }} 道题</span>
        <span v-if="!isMobile && session.token" class="tablet-progress-pill">
          已通过 {{ solvedIds.size }}
          <template v-if="attemptedIds.size"> · 尝试过 {{ attemptedIds.size }}</template>
        </span>
      </div>
      <p class="list-heading-subtitle">
        精选 AtCoder、ABC、ARC、ADT 与 PAST 算法真题，支持智能检索、状态筛选与多维排序
      </p>
    </div>
    <RouterLink v-if="session.isAdmin" v-slot="{ href, navigate }" to="/admin/questions/new" custom>
      <NButton tag="a" :href="href" type="primary" class="new-question-btn" @click="navigate">
        <template #icon>
          <Plus :size="16" aria-hidden="true" />
        </template>
        新建题目
      </NButton>
    </RouterLink>
  </div>

  <div class="question-page-grid">
    <div class="question-main-column">
      <!-- Desktop / Tablet Search & Filter Panel -->
      <div class="question-search" :class="{ 'is-mobile-sticky': isMobile }">
        <form class="list-filters" aria-label="筛选条件" @submit.prevent="search">
          <div class="filter-field filter-field-title">
            <label v-if="!isMobile" for="filter-title">标题 / 编号 / tag: 检索</label>
            <label v-else for="filter-title" class="sr-only">标题</label>
            <div class="mobile-search-row">
              <NInput
                v-model:value="filters.title"
                clearable
                placeholder="搜索标题、比赛号、#题号 或 tag:贪心（按 / 聚焦）"
                :input-props="{ id: 'filter-title' }"
                @clear="clearFilter('title')"
              >
                <template #prefix>
                  <Search :size="15" aria-hidden="true" />
                </template>
                <template v-if="!isMobile" #suffix>
                  <kbd class="search-kbd" aria-hidden="true">/</kbd>
                </template>
              </NInput>
              <NButton v-if="isMobile" attr-type="submit" type="primary" class="mobile-search-btn">
                搜索
              </NButton>
              <NButton
                v-if="isMobile"
                secondary
                :type="activeFilterCount > 0 ? 'primary' : 'default'"
                aria-label="打开更多筛选"
                @click="mobileFilterOpen = true"
              >
                <template #icon>
                  <SlidersHorizontal :size="15" aria-hidden="true" />
                </template>
                筛选<template v-if="activeFilterCount">({{ activeFilterCount }})</template>
              </NButton>
            </div>
          </div>

          <template v-if="!isMobile">
            <div class="filter-field filter-field-compact">
              <label for="filter-tag">标签筛选</label>
              <NInput
                v-model:value="filters.tag"
                clearable
                placeholder="如 贪心 / DP / ARC"
                :input-props="{ id: 'filter-tag', list: 'popular-tag-datalist' }"
                @clear="clearFilter('tag')"
              >
                <template #prefix>
                  <Tag :size="14" aria-hidden="true" />
                </template>
              </NInput>
              <datalist id="popular-tag-datalist">
                <option v-for="item in popularTags" :key="item" :value="item" />
              </datalist>
            </div>

            <div class="filter-field filter-field-select">
              <span id="filter-difficulty">难度</span>
              <NSelect
                v-model:value="filters.difficulty"
                :options="[...difficultyOptions]"
                aria-labelledby="filter-difficulty"
                placeholder="全部难度"
                clearable
                @update:value="search"
              />
            </div>

            <div class="filter-field filter-field-select">
              <span id="filter-status">做题状态</span>
              <NSelect
                v-model:value="filters.status"
                :options="[...statusOptions]"
                aria-labelledby="filter-status"
                @update:value="search"
              />
            </div>

            <div class="filter-field filter-field-sort">
              <span id="filter-sort">排序方式</span>
              <NSelect
                v-model:value="filters.sort"
                :options="[...sortOptions]"
                aria-labelledby="filter-sort"
                @update:value="search"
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
          </template>
        </form>

        <!-- Source & Status Chips Bar -->
        <div class="filter-bottom-bar">
          <div class="quick-tags" role="group" aria-label="题源与状态快捷筛选">
            <span v-if="!isMobile" class="quick-chips-label">题源：</span>
            <button
              type="button"
              class="chip-btn"
              :class="{ 'is-active': !applied.tag }"
              @click="pickSourceChip(null)"
            >
              全部
            </button>
            <button
              v-for="src in SOURCE_CATEGORIES"
              :key="src"
              type="button"
              class="chip-btn"
              :class="{ 'is-active': applied.tag === src }"
              @click="pickSourceChip(src)"
            >
              {{ src }}
            </button>

            <template v-if="isMobile">
              <span class="chip-divider" aria-hidden="true" />
              <button
                type="button"
                class="chip-btn"
                :class="{ 'is-active': appliedStatus === 'unsolved' }"
                @click="pickStatusChip(appliedStatus === 'unsolved' ? 'all' : 'unsolved')"
              >
                未做
              </button>
              <button
                type="button"
                class="chip-btn"
                :class="{ 'is-active': appliedStatus === 'solved' }"
                @click="pickStatusChip(appliedStatus === 'solved' ? 'all' : 'solved')"
              >
                已通过
              </button>
              <button
                type="button"
                class="chip-btn"
                :class="{ 'is-active': appliedStatus === 'attempted' }"
                @click="pickStatusChip(appliedStatus === 'attempted' ? 'all' : 'attempted')"
              >
                尝试过
              </button>
            </template>
          </div>

          <div
            v-if="
              !isMobile ||
              applied.title ||
              applied.tag ||
              applied.difficulty !== undefined ||
              appliedStatus !== 'all' ||
              appliedSort !== 'default'
            "
            class="filter-summary-right"
          >
            <button
              v-if="applied.title"
              type="button"
              class="filter-token filter-token-btn"
              aria-label="移除关键词筛选"
              @click="clearFilter('title')"
            >
              <span>检索: {{ applied.title }}</span>
              <X :size="12" aria-hidden="true" />
            </button>
            <button
              v-if="applied.tag"
              type="button"
              class="filter-token filter-token-btn"
              aria-label="移除分类筛选"
              @click="clearFilter('tag')"
            >
              <span>标签: {{ applied.tag }}</span>
              <X :size="12" aria-hidden="true" />
            </button>
            <button
              v-if="applied.difficulty !== undefined"
              type="button"
              class="filter-token filter-token-btn"
              aria-label="移除等级筛选"
              @click="clearFilter('difficulty')"
            >
              <span>难度: {{ difficultyOptions[applied.difficulty].label }}</span>
              <X :size="12" aria-hidden="true" />
            </button>
            <button
              v-if="appliedStatus !== 'all'"
              type="button"
              class="filter-token filter-token-btn"
              aria-label="移除状态筛选"
              @click="clearFilter('status')"
            >
              <span>{{ statusOptions.find((s) => s.value === appliedStatus)?.label }}</span>
              <X :size="12" aria-hidden="true" />
            </button>
            <button
              v-if="appliedSort !== 'default'"
              type="button"
              class="filter-token filter-token-btn"
              aria-label="移除排序"
              @click="clearFilter('sort')"
            >
              <span>{{ sortOptions.find((s) => s.value === appliedSort)?.label }}</span>
              <X :size="12" aria-hidden="true" />
            </button>
            <button
              v-if="activeFilterCount > 1"
              type="button"
              class="clear-all-link"
              @click="reset"
            >
              清空
            </button>
            <span v-if="!loading && !error && !isMobile" class="match-summary">
              匹配 <strong class="match-total">{{ total }}</strong> 题
            </span>
          </div>
        </div>
      </div>

      <!-- Results Table / Mobile Compact Rows -->
      <div class="table-panel question-results">
        <p v-if="error" role="alert">
          {{ error }} <NButton size="small" @click="attempt++">重试</NButton>
        </p>

        <NDataTable
          v-if="!isMobile"
          remote
          :bordered="false"
          :loading="loading"
          :columns="columns"
          :data="records"
          :row-key="(row) => row.questionId"
          :scroll-x="760"
          @update:sorter="handleTableSort"
        >
          <template #empty>
            <NEmpty description="暂无题目" />
          </template>
        </NDataTable>

        <div v-else class="mobile-card-list mobile-compact-list">
          <template v-if="loading">
            <div v-for="n in 6" :key="n" class="mobile-card mobile-question-row">
              <NSkeleton text style="width: 65%; height: 18px" />
              <NSkeleton text style="width: 42%; height: 13px" />
            </div>
          </template>
          <div v-else-if="!mobileDisplayRecords.length" class="mobile-empty">
            <NEmpty description="暂无题目" />
          </div>
          <template v-else>
            <article
              v-for="row in mobileDisplayRecords"
              :key="row.questionId"
              class="mobile-card mobile-question-row"
            >
              <div class="mobile-row-status">
                <component :is="() => renderStatusIcon(row.questionId, 16)" />
              </div>

              <div class="mobile-row-main">
                <RouterLink
                  :to="`/questions/${row.questionId}`"
                  :aria-label="row.title"
                  class="mobile-row-title-link"
                  @mouseenter="prefetchQuestionDetail"
                  @focus="prefetchQuestionDetail"
                >
                  {{ splitQuestionTitle(row.title).name }}
                </RouterLink>
                <div class="mobile-row-sub">
                  <span class="record-id question-id">#{{ row.questionId }}</span>
                  <template v-if="splitQuestionTitle(row.title).code">
                    <span class="sub-dot" aria-hidden="true">·</span>
                    <span class="problem-code">{{ splitQuestionTitle(row.title).code }}</span>
                  </template>
                  <template v-for="tag in cleanQuestionTags(row.tags).slice(0, 2)" :key="tag">
                    <span class="sub-dot" aria-hidden="true">·</span>
                    <span class="mobile-inline-tag">{{ tag }}</span>
                  </template>
                </div>
              </div>

              <div class="mobile-row-aside">
                <span class="difficulty-pill is-compact" :class="difficultyToneClass[row.detail]">
                  <span class="difficulty-dot" aria-hidden="true" />
                  <span>{{ row.detail }}</span>
                </span>
                <span class="mobile-row-rate">
                  {{
                    row.submitNum
                      ? `${Math.round((row.acceptedNum / row.submitNum) * 100)}%`
                      : '暂无'
                  }}
                </span>
              </div>
            </article>

            <div v-if="hasMoreMobile" ref="mobileSentinelRef" class="mobile-load-more">
              <NButton size="small" secondary :loading="loadingMoreMobile" @click="loadMoreMobile">
                {{
                  loadingMoreMobile
                    ? '正在加载更多题目…'
                    : `继续加载（已显示 ${mobileDisplayRecords.length} / ${total}）`
                }}
              </NButton>
            </div>
          </template>
        </div>

        <NPagination
          v-if="!isMobile && total > 0 && (total > pageSize || pageSize !== 20)"
          :page="current"
          :item-count="total"
          :page-size="pageSize"
          :page-sizes="[20, 50, 100]"
          :page-slot="8"
          show-size-picker
          show-quick-jumper
          :disabled="loading"
          @update:page="changePage"
          @update:page-size="changePageSize"
        />
        <NPagination
          v-else-if="isMobile && current > 1 && total > pageSize"
          :page="current"
          :item-count="total"
          :page-size="pageSize"
          :page-slot="5"
          :disabled="loading"
          @update:page="changePage"
        />
      </div>
    </div>

    <!-- Desktop Right Sidebar (>= 1280px via CSS) -->
    <aside class="question-sidebar" aria-label="刷题进度与快捷入口">
      <section class="sidebar-card progress-card">
        <div class="sidebar-card-header">
          <Sparkles :size="15" aria-hidden="true" />
          <h2>我的进度</h2>
        </div>

        <div class="progress-ring-row">
          <div class="progress-ring-wrap" aria-hidden="true">
            <svg viewBox="0 0 84 84" class="progress-ring-svg">
              <circle class="progress-ring-bg" cx="42" cy="42" r="34" />
              <circle
                class="progress-ring-fg"
                cx="42"
                cy="42"
                r="34"
                :stroke-dasharray="ringCircumference"
                :stroke-dashoffset="ringDashOffset"
              />
            </svg>
            <div class="progress-ring-label">
              <strong>{{ progressPercent }}%</strong>
              <span>完成率</span>
            </div>
          </div>

          <div class="progress-metrics">
            <button
              type="button"
              class="metric-row"
              :class="{ 'is-selected': appliedStatus === 'solved' }"
              @click="pickStatusChip(appliedStatus === 'solved' ? 'all' : 'solved')"
            >
              <span class="metric-dot is-solved" aria-hidden="true" />
              <span class="metric-name">已通过</span>
              <strong>{{ solvedIds.size }}</strong>
            </button>
            <button
              type="button"
              class="metric-row"
              :class="{ 'is-selected': appliedStatus === 'attempted' }"
              @click="pickStatusChip(appliedStatus === 'attempted' ? 'all' : 'attempted')"
            >
              <span class="metric-dot is-attempted" aria-hidden="true" />
              <span class="metric-name">尝试过</span>
              <strong>{{ attemptedIds.size }}</strong>
            </button>
            <button
              type="button"
              class="metric-row"
              :class="{ 'is-selected': appliedStatus === 'unsolved' }"
              @click="pickStatusChip(appliedStatus === 'unsolved' ? 'all' : 'unsolved')"
            >
              <span class="metric-dot is-unsolved" aria-hidden="true" />
              <span class="metric-name">未挑战</span>
              <strong>
                {{ Math.max(0, effectiveCatalogCount - solvedIds.size - attemptedIds.size) }}
              </strong>
            </button>
          </div>
        </div>
      </section>

      <section v-if="recommendedContinue" class="sidebar-card continue-card">
        <div class="sidebar-card-header">
          <Compass :size="15" aria-hidden="true" />
          <h2>{{ recommendedContinue.isResume ? '继续上次做题' : '推荐开始' }}</h2>
        </div>
        <div class="continue-body">
          <div class="continue-meta">
            <span class="record-id">#{{ recommendedContinue.id }}</span>
            <span v-if="recommendedContinue.code" class="problem-code">
              {{ recommendedContinue.code }}
            </span>
          </div>
          <p class="continue-title">{{ recommendedContinue.name }}</p>
          <RouterLink
            :to="`/questions/${recommendedContinue.id}`"
            class="continue-cta"
            @mouseenter="prefetchQuestionDetail"
          >
            <span>{{ recommendedContinue.isResume ? '继续做题' : '立即挑战' }}</span>
            <ArrowRight :size="14" aria-hidden="true" />
          </RouterLink>
        </div>
      </section>

      <section class="sidebar-card popular-tags-card">
        <div class="sidebar-card-header">
          <Flame :size="15" aria-hidden="true" />
          <h2>热门算法标签</h2>
        </div>
        <div class="sidebar-tag-cloud">
          <RouterLink
            v-for="tag in popularTags"
            :key="tag"
            :to="{
              query: {
                ...route.query,
                tag: applied.tag === tag ? undefined : tag,
                current: undefined,
              },
            }"
            class="cloud-tag-btn"
            :class="{ 'is-active': applied.tag === tag }"
          >
            {{ tag }}
          </RouterLink>
        </div>
      </section>
    </aside>
  </div>

  <!-- Mobile Bottom Filter Drawer -->
  <NDrawer v-model:show="mobileFilterOpen" placement="bottom" :height="410">
    <NDrawerContent title="筛选与排序" closable>
      <div class="mobile-drawer-form">
        <div class="filter-field">
          <label for="mobile-filter-tag">标签筛选</label>
          <NInput
            v-model:value="filters.tag"
            clearable
            placeholder="输入算法标签（如 贪心、DP）"
            :input-props="{ id: 'mobile-filter-tag' }"
          />
        </div>
        <div class="filter-field">
          <span id="mobile-filter-difficulty">难度等级</span>
          <NSelect
            v-model:value="filters.difficulty"
            :options="[...difficultyOptions]"
            aria-labelledby="mobile-filter-difficulty"
            placeholder="全部难度"
            clearable
          />
        </div>
        <div class="filter-field">
          <span id="mobile-filter-status">做题状态</span>
          <NSelect
            v-model:value="filters.status"
            :options="[...statusOptions]"
            aria-labelledby="mobile-filter-status"
          />
        </div>
        <div class="filter-field">
          <span id="mobile-filter-sort">排序方式</span>
          <NSelect
            v-model:value="filters.sort"
            :options="[...sortOptions]"
            aria-labelledby="mobile-filter-sort"
          />
        </div>
        <div class="mobile-drawer-actions">
          <NButton block @click="reset">重置全部</NButton>
          <NButton type="primary" block @click="search">应用筛选</NButton>
        </div>
      </div>
    </NDrawerContent>
  </NDrawer>

  <button
    v-if="isMobile && showBackTop"
    type="button"
    class="mobile-back-top"
    aria-label="回到顶部"
    @click="scrollToTop"
  >
    <ArrowUp :size="18" aria-hidden="true" />
  </button>
</template>

<style scoped>
.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
}

.list-heading-title-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
}

.title-count-pill,
.tablet-progress-pill {
  display: inline-flex;
  align-items: center;
  padding: 2px 11px;
  border: 1px solid var(--oj-border);
  border-radius: 999px;
  font-size: 12px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}

.title-count-pill {
  background: var(--oj-info-bg);
  color: var(--oj-link);
}

.tablet-progress-pill {
  background: var(--oj-success-bg);
  color: var(--oj-success);
}

.new-question-btn {
  flex: none;
  font-weight: 650;
}

/* Desktop 2-Column Layout (>= 1280px shows sidebar) */
.question-page-grid {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: var(--oj-space-6);
  align-items: start;
}

.question-main-column {
  min-width: 0;
}

.question-sidebar {
  display: none;
}

@media (min-width: 1280px) {
  .question-page-grid {
    grid-template-columns: minmax(0, 1fr) 292px;
  }

  .question-sidebar {
    position: sticky;
    top: 74px;
    display: grid;
    gap: 14px;
  }

  .tablet-progress-pill {
    display: none;
  }
}

/* Search & Filter Bar */
.filter-field-title {
  flex: 2 1 250px;
}

.filter-field-compact {
  flex: 1 1 140px;
}

.filter-field-select {
  flex: 0.9 1 126px;
}

.filter-field-sort {
  flex: 1.1 1 154px;
}

.mobile-search-row {
  display: flex;
  align-items: center;
  gap: 8px;
}

.search-kbd {
  display: inline-grid;
  place-items: center;
  min-width: 20px;
  height: 20px;
  padding: 0 5px;
  border: 1px solid var(--oj-border);
  border-radius: 5px;
  background: var(--oj-subtle);
  color: var(--oj-muted);
  font: 600 11px/1 var(--oj-code-font);
}

.filter-bottom-bar {
  border-top: 1px solid var(--oj-border);
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px 14px;
  padding: 10px var(--oj-space-4);
  background: var(--oj-subtle);
}

.quick-tags {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}

.chip-divider {
  width: 1px;
  height: 16px;
  margin-inline: 2px;
  background: var(--oj-border-strong);
  flex: none;
}

.filter-summary-right {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  margin-inline-start: auto;
  font-size: 13px;
  color: var(--oj-muted);
}

.clear-all-link {
  border: 0;
  padding: 2px 6px;
  background: transparent;
  color: var(--oj-link);
  font: inherit;
  font-size: 12px;
  font-weight: 650;
  cursor: pointer;
}

.clear-all-link:hover {
  text-decoration: underline;
}

.match-summary {
  color: var(--oj-ink);
  font-size: 13px;
  font-weight: 500;
}

.match-total {
  color: var(--oj-link);
  font-weight: 750;
  font-variant-numeric: tabular-nums;
}

.filter-token-btn {
  color: var(--oj-ink);
  cursor: pointer;
  font: inherit;
  font-size: 12px;
}

.filter-token-btn:hover {
  border-color: var(--oj-link);
  color: var(--oj-link);
}

/* Table Cell Styles */
:deep(.status-badge) {
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

:deep(.status-badge.is-solved) {
  color: var(--oj-success);
}

:deep(.status-badge.is-attempted) {
  color: var(--oj-warning);
}

:deep(.status-badge.is-unsolved) {
  color: var(--oj-border-strong);
}

:deep(.q-title-cell) {
  display: inline-grid;
  gap: 2px;
  text-decoration: none;
}

:deep(.q-title-name) {
  color: var(--oj-ink);
  font-weight: 650;
  line-height: 1.35;
  transition: color 130ms ease;
}

:deep(.q-title-cell:hover .q-title-name) {
  color: var(--oj-link);
  text-decoration: underline;
}

:deep(.difficulty-pill) {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 2px 10px;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 700;
  white-space: nowrap;
}

:deep(.difficulty-pill.is-compact) {
  padding: 1px 8px;
  font-size: 11px;
  gap: 4px;
}

:deep(.difficulty-dot) {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: currentColor;
}

:deep(.difficulty-pill.is-easy) {
  background: var(--oj-success-bg);
  color: var(--oj-success);
}

:deep(.difficulty-pill.is-medium) {
  background: var(--oj-warning-bg);
  color: var(--oj-warning);
}

:deep(.difficulty-pill.is-hard) {
  background: var(--oj-error-background);
  color: var(--oj-error);
}

:deep(.topic-more) {
  display: inline-flex;
  align-items: center;
  padding: 1px 6px;
  border-radius: 6px;
  background: var(--oj-subtle);
  color: var(--oj-muted);
  font-size: 11px;
  font-weight: 650;
}

:deep(.tags-empty-dash),
:deep(.pass-rate-empty) {
  color: var(--oj-muted);
  font-size: 12px;
  font-weight: 500;
}

:deep(.pass-rate-cell) {
  display: inline-flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 4px;
  width: 78px;
}

:deep(.pass-rate-text) {
  color: var(--oj-ink);
  font-size: 13px;
  font-weight: 650;
  font-variant-numeric: tabular-nums;
}

:deep(.pass-rate-track) {
  display: block;
  width: 100%;
  height: 5px;
  border-radius: 999px;
  background: var(--oj-border);
  overflow: hidden;
}

:deep(.pass-rate-fill) {
  display: block;
  height: 100%;
  border-radius: 999px;
  background: var(--oj-accent-gradient);
}

/* Right Sidebar Cards */
.sidebar-card {
  padding: 16px;
  border: 1px solid var(--oj-glass-edge);
  border-radius: 14px;
  background: var(--oj-glass);
  box-shadow: var(--oj-glass-shadow);
  backdrop-filter: blur(14px);
}

.sidebar-card-header {
  display: flex;
  align-items: center;
  gap: 7px;
  margin-bottom: 12px;
  color: var(--oj-ink);
}

.sidebar-card-header h2 {
  margin: 0;
  font-size: 14px;
  font-weight: 700;
}

.progress-ring-row {
  display: grid;
  grid-template-columns: 84px minmax(0, 1fr);
  align-items: center;
  gap: 14px;
}

.progress-ring-wrap {
  position: relative;
  width: 84px;
  height: 84px;
}

.progress-ring-svg {
  width: 84px;
  height: 84px;
  transform: rotate(-90deg);
}

.progress-ring-bg {
  fill: none;
  stroke: var(--oj-border);
  stroke-width: 7;
}

.progress-ring-fg {
  fill: none;
  stroke: var(--oj-link);
  stroke-width: 7;
  stroke-linecap: round;
  transition: stroke-dashoffset 280ms ease;
}

.progress-ring-label {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  line-height: 1.15;
}

.progress-ring-label strong {
  font-size: 16px;
  font-weight: 750;
  font-variant-numeric: tabular-nums;
}

.progress-ring-label span {
  color: var(--oj-muted);
  font-size: 10px;
}

.progress-metrics {
  display: grid;
  gap: 5px;
}

.metric-row {
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 5px 8px;
  border: 1px solid transparent;
  border-radius: 8px;
  background: var(--oj-subtle);
  color: var(--oj-ink);
  font: inherit;
  font-size: 12px;
  cursor: pointer;
  transition: border-color 120ms ease;
}

.metric-row:hover,
.metric-row.is-selected {
  border-color: var(--oj-link);
}

.metric-name {
  color: var(--oj-muted);
}

.metric-row strong {
  margin-inline-start: auto;
  font-variant-numeric: tabular-nums;
}

.metric-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
}

.metric-dot.is-solved {
  background: var(--oj-success);
}

.metric-dot.is-attempted {
  background: var(--oj-warning);
}

.metric-dot.is-unsolved {
  background: var(--oj-border-strong);
}

.continue-body {
  display: grid;
  gap: 6px;
}

.continue-meta {
  display: flex;
  align-items: center;
  gap: 8px;
  color: var(--oj-muted);
}

.continue-title {
  margin: 0;
  font-size: 14px;
  font-weight: 700;
  color: var(--oj-ink);
  line-height: 1.4;
}

.continue-cta {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  margin-top: 4px;
  padding: 7px 12px;
  border-radius: 9px;
  background: var(--oj-accent-gradient);
  color: #fff;
  font-size: 13px;
  font-weight: 650;
  text-decoration: none;
  box-shadow: 0 2px 8px var(--oj-control-glow);
}

.continue-cta:hover {
  color: #fff;
  opacity: 0.94;
}

.sidebar-tag-cloud {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.cloud-tag-btn {
  display: inline-flex;
  align-items: center;
  padding: 4px 10px;
  text-decoration: none;
  border: 1px solid var(--oj-border);
  border-radius: 999px;
  background: var(--oj-surface);
  color: var(--oj-ink);
  font: inherit;
  font-size: 12px;
  font-weight: 550;
  cursor: pointer;
  transition:
    border-color 120ms ease,
    color 120ms ease,
    background-color 120ms ease;
}

.cloud-tag-btn:hover {
  border-color: var(--oj-link);
  color: var(--oj-link);
}

.cloud-tag-btn.is-active {
  border-color: transparent;
  background: var(--oj-accent-gradient);
  color: #fff;
}

/* Mobile Compact List (<768px) */
@media (max-width: 767px) {
  .question-search.is-mobile-sticky {
    position: sticky;
    top: 52px;
    z-index: 25;
    margin-bottom: 10px;
  }

  .mobile-search-btn {
    padding-inline: 12px;
  }

  .filter-bottom-bar {
    padding: 8px 10px;
    gap: 6px;
  }

  .quick-tags {
    flex-wrap: nowrap;
    overflow-x: auto;
    width: 100%;
    scrollbar-width: none;
  }

  .quick-tags::-webkit-scrollbar {
    display: none;
  }

  .filter-summary-right {
    margin-inline-start: 0;
  }

  .mobile-compact-list {
    gap: 0;
    padding: 0;
  }

  .mobile-question-row {
    position: relative;
    display: grid;
    grid-template-columns: 24px minmax(0, 1fr) auto;
    align-items: center;
    gap: 10px;
    min-height: 62px;
    padding: 9px 12px;
    border: 0;
    border-bottom: 1px solid var(--oj-border);
    border-radius: 0;
    box-shadow: none;
    background: var(--oj-surface);
  }

  .mobile-question-row:last-of-type {
    border-bottom: 0;
  }

  .mobile-question-row:active {
    background: var(--oj-hover);
  }

  .mobile-row-status {
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .mobile-row-main {
    display: grid;
    gap: 3px;
    min-width: 0;
  }

  .mobile-row-title-link {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--oj-ink);
    font-size: 14px;
    font-weight: 650;
    line-height: 1.3;
    text-decoration: none;
  }

  .mobile-row-title-link::after {
    content: '';
    position: absolute;
    inset: 0;
  }

  .mobile-row-sub {
    display: flex;
    align-items: center;
    gap: 4px;
    min-width: 0;
    overflow: hidden;
    white-space: nowrap;
    color: var(--oj-muted);
    font-size: 11.5px;
  }

  .sub-dot {
    opacity: 0.6;
  }

  .mobile-inline-tag {
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .mobile-row-aside {
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    gap: 3px;
  }

  .mobile-row-rate {
    color: var(--oj-muted);
    font-size: 11px;
    font-variant-numeric: tabular-nums;
  }

  .mobile-load-more {
    display: flex;
    justify-content: center;
    padding: 12px;
    border-top: 1px solid var(--oj-border);
  }
}

.mobile-drawer-form {
  display: grid;
  gap: 12px;
}

.mobile-drawer-actions {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;
  margin-top: 6px;
}

.mobile-back-top {
  position: fixed;
  right: 16px;
  bottom: calc(74px + env(safe-area-inset-bottom));
  z-index: 35;
  display: grid;
  place-items: center;
  width: 44px;
  height: 44px;
  border: 1px solid var(--oj-border);
  border-radius: 50%;
  background: var(--oj-glass-strong);
  color: var(--oj-link);
  box-shadow: var(--oj-elevated-shadow);
  cursor: pointer;
}
</style>
