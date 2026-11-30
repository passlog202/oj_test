<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { NButton, NPagination, NPopconfirm, NSwitch, NTag } from 'naive-ui'
import {
  contestError,
  contestStateLabels,
  getContest,
  joinContest,
  publishContest,
  unfreezeContest,
  type ContestDetail,
} from '../../api/contests'
import { useContestLeaderboard } from '../../composables/useContestLeaderboard'
import { useSessionStore } from '../../stores/session'

const { contestId } = defineProps<{ contestId: string }>()
const session = useSessionStore()
const lifetime = new AbortController()
const detail = ref<ContestDetail>()
const busy = ref(false)
const error = ref('')
const fullBoard = ref(false)
const showFullBoard = computed(() => fullBoard.value && session.isAdmin)
const enabled = computed(() => !!detail.value && detail.value.contest.state !== 'DRAFT')
const {
  board,
  page,
  error: boardError,
  refreshing,
  refresh,
} = useContestLeaderboard(contestId, enabled, showFullBoard)
const state = computed(() => board.value?.state ?? detail.value?.contest.state)
const canJoin = computed(
  () => state.value === 'UPCOMING' || state.value === 'RUNNING' || state.value === 'FROZEN',
)
const canUnfreeze = computed(() => !!detail.value?.contest.freezeTime && state.value === 'ENDED')
const maxPage = computed(() =>
  board.value ? Math.max(1, Math.ceil(board.value.total / board.value.pageSize)) : 1,
)
const remaining = ref('')
let referenceTime = 0
let receivedAt = 0
let detailRequest: AbortController | undefined
const date = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium', timeStyle: 'medium' })

function updateCountdown() {
  const data = detail.value?.contest
  if (!data || !canJoin.value) {
    remaining.value = ''
    return
  }
  const target = state.value === 'UPCOMING' ? data.startTime : data.endTime
  const seconds = Math.max(
    0,
    Math.ceil((Date.parse(target) - referenceTime - (performance.now() - receivedAt)) / 1000),
  )
  const hours = Math.floor(seconds / 3600)
  const minutes = Math.floor(seconds / 60) % 60
  remaining.value = [hours, minutes, seconds % 60]
    .map((part) => String(part).padStart(2, '0'))
    .join(':')
}

watch(
  () => board.value?.serverTime ?? detail.value?.serverTime,
  (value) => {
    if (!value) return
    referenceTime = Date.parse(value)
    receivedAt = performance.now()
    updateCountdown()
  },
)

const timer = setInterval(updateCountdown, 1000)
onBeforeUnmount(() => {
  clearInterval(timer)
  lifetime.abort()
  detailRequest?.abort()
})

async function load() {
  detailRequest?.abort()
  const request = new AbortController()
  detailRequest = request
  try {
    const value = await getContest(contestId, request.signal)
    if (!request.signal.aborted) detail.value = value
  } catch (cause) {
    if (!request.signal.aborted) error.value = contestError(cause)
  }
}

async function change(mutate?: () => Promise<unknown>) {
  if (busy.value) return
  error.value = ''
  busy.value = true
  try {
    if (mutate) await mutate()
    if (lifetime.signal.aborted) return
    await load()
    if (mutate && !lifetime.signal.aborted && enabled.value) void refresh()
  } catch (cause) {
    if (!lifetime.signal.aborted) error.value = contestError(cause)
  } finally {
    busy.value = false
  }
}

watch(
  () => board.value?.state,
  (newState) => {
    if (newState && newState !== detail.value?.contest.state) void load()
  },
)

function publish() {
  const version = detail.value?.contest.version
  if (version) void change(() => publishContest(contestId, version, lifetime.signal))
}

function label(order: number) {
  return String.fromCharCode(64 + order)
}

function cellLabel(cell: NonNullable<typeof board.value>['records'][number]['problems'][number]) {
  const attempts = cell.frozenAttempts ? ` · 待定 ${cell.frozenAttempts}` : ''
  if (cell.state === 'SOLVED') return `${cell.penaltyMinutes} 分钟${attempts}`
  if (cell.state === 'PENDING_FROZEN') return `待定 ${cell.frozenAttempts}`
  return cell.wrongAttempts ? `未通过 ${cell.wrongAttempts} 次` : '—'
}

void change()
</script>

<template>
  <section>
    <RouterLink to="/contests">返回竞赛</RouterLink>
    <div v-if="error" role="alert" class="contest-error">
      {{ error }}
      <NButton v-if="!detail" size="small" @click="change()">重试</NButton>
    </div>
    <p v-if="!detail && busy" role="status">正在加载竞赛…</p>
    <template v-if="detail && state">
      <header class="contest-head">
        <div class="contest-title">
          <h1>{{ detail.contest.title }}</h1>
          <NTag :type="state === 'FROZEN' ? 'warning' : canJoin ? 'info' : 'default'">
            {{ contestStateLabels[state] }}
          </NTag>
        </div>
        <p v-if="detail.description" class="description">{{ detail.description }}</p>
        <dl class="schedule">
          <div>
            <dt>开赛</dt>
            <dd>{{ date.format(new Date(detail.contest.startTime)) }}</dd>
          </div>
          <div>
            <dt>结束</dt>
            <dd>{{ date.format(new Date(detail.contest.endTime)) }}</dd>
          </div>
          <div v-if="detail.contest.freezeTime">
            <dt>封榜</dt>
            <dd>{{ date.format(new Date(detail.contest.freezeTime)) }}</dd>
          </div>
          <div v-if="detail.contest.unfreezeTime">
            <dt>自动解榜</dt>
            <dd>{{ date.format(new Date(detail.contest.unfreezeTime)) }}</dd>
          </div>
          <div v-if="remaining">
            <dt>{{ state === 'UPCOMING' ? '距开赛' : '距结束' }}</dt>
            <dd>{{ remaining }}</dd>
          </div>
        </dl>
        <div class="filter-actions">
          <NButton
            v-if="session.isAdmin && state === 'DRAFT'"
            type="primary"
            :loading="busy"
            @click="publish"
            >发布竞赛</NButton
          >
          <NButton
            v-if="canJoin && !detail.joined"
            type="primary"
            :loading="busy"
            @click="change(() => joinContest(contestId, lifetime.signal))"
            >报名参赛</NButton
          >
          <NTag v-if="detail.joined" type="success">已报名</NTag>
          <NPopconfirm
            v-if="session.isAdmin && canUnfreeze"
            @positive-click="change(() => unfreezeContest(contestId, lifetime.signal))"
          >
            <template #trigger><NButton :loading="busy">解榜</NButton></template>
            解榜后所有参赛者都能看到封榜期间的成绩。确认解榜？
          </NPopconfirm>
        </div>
      </header>
      <section v-if="detail.problems.length" class="contest-section">
        <h2>竞赛题目</h2>
        <ol class="problems">
          <li v-for="problem in detail.problems" :key="problem.questionId">
            <span aria-hidden="true" class="letter">{{ label(problem.displayOrder) }}</span>
            <RouterLink
              v-if="state !== 'DRAFT' && state !== 'UPCOMING'"
              :to="`/contests/${contestId}/questions/${problem.questionId}`"
            >
              {{ problem.title }}
            </RouterLink>
            <span v-else>{{ problem.title ?? '题目 ' + problem.questionId }}</span>
          </li>
        </ol>
      </section>
      <p v-else-if="state === 'UPCOMING'">题目将在开赛后开放。</p>
      <section v-if="enabled" class="contest-section">
        <div class="board-toolbar">
          <h2>排行榜</h2>
          <label v-if="session.isAdmin" class="board-view">
            <NSwitch v-model:value="fullBoard" aria-label="查看管理员全量榜" />
            管理员全量榜
          </label>
          <NButton size="small" :loading="refreshing" @click="refresh">刷新</NButton>
        </div>
        <p v-if="boardError" role="alert">{{ boardError }}。请刷新排行榜。</p>
        <template v-if="board">
          <p v-if="board.masked" class="freeze-notice" role="status">
            当前为封榜视图，封榜后的提交只显示待定数量。
          </p>
          <p v-if="!board.records.length">还没有参赛者。</p>
          <div v-else class="board-scroll" tabindex="0" aria-label="竞赛排名">
            <table>
              <thead>
                <tr>
                  <th scope="col">名次</th>
                  <th scope="col">参赛者</th>
                  <th scope="col">通过</th>
                  <th scope="col">罚时（分钟）</th>
                  <th
                    v-for="(problem, index) in board.records[0]?.problems"
                    :key="problem.questionId"
                    scope="col"
                  >
                    {{ label(index + 1) }}
                  </th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="rank in board.records" :key="rank.userId">
                  <td>{{ rank.rank }}</td>
                  <th scope="row">
                    <RouterLink :to="'/users/' + rank.userId">用户 {{ rank.userId }}</RouterLink>
                  </th>
                  <td>{{ rank.solvedCount }}</td>
                  <td>{{ rank.totalPenaltyMinutes }}</td>
                  <td v-for="cell in rank.problems" :key="cell.questionId" :data-state="cell.state">
                    {{ cellLabel(cell) }}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </template>
        <p v-else-if="!boardError" role="status">正在加载排行榜…</p>
        <NPagination
          v-if="maxPage > 1 || page > 1"
          v-model:page="page"
          :page-count="Math.max(maxPage, page)"
        />
      </section>
    </template>
  </section>
</template>

<style scoped>
.contest-head,
.contest-section,
.contest-error {
  margin-top: 16px;
}
.contest-title,
.board-toolbar,
.board-view {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
}
.contest-title h1,
.board-toolbar h2 {
  margin: 0;
  overflow-wrap: anywhere;
}
.description {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.schedule {
  display: flex;
  flex-wrap: wrap;
  gap: 12px 24px;
}
.schedule dt {
  color: var(--oj-muted);
}
.schedule dd {
  margin: 4px 0 0;
  font-variant-numeric: tabular-nums;
}
.problems {
  list-style: none;
  padding: 0;
}
.problems li {
  display: flex;
  gap: 10px;
  padding: 8px 0;
}
.letter {
  font-family: var(--oj-code-font);
  color: var(--oj-muted);
}
.board-scroll {
  margin: 12px 0;
  overflow-x: auto;
  border: 1px solid var(--oj-border);
  border-radius: 8px;
}
table {
  width: 100%;
  border-collapse: collapse;
  text-align: left;
  white-space: nowrap;
  background: var(--oj-surface);
}
th,
td {
  padding: 10px 14px;
  border-bottom: 1px solid var(--oj-border);
}
thead {
  background: var(--oj-subtle);
}
tr:last-child td,
tbody tr:last-child th {
  border-bottom: 0;
}
td[data-state='SOLVED'] {
  color: var(--oj-success);
}
td[data-state='PENDING_FROZEN'],
.freeze-notice {
  color: var(--oj-warning);
}
</style>
