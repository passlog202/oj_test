<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { NButton, NPagination, NTag } from 'naive-ui'
import {
  contestError,
  contestStateLabels,
  listContests,
  type ContestSummary,
} from '../../api/contests'
import { useSessionStore } from '../../stores/session'

const session = useSessionStore()
const current = ref(1)
const contests = ref<ContestSummary[]>([])
const totalPages = ref(1)
const error = ref('')
const busy = ref(true)
const reload = ref(0)
const includeDrafts = computed(() => session.isAdmin)
const localTime = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium', timeStyle: 'medium' })

watch(
  [current, includeDrafts, reload],
  async ([page, drafts], _old, cleanup) => {
    const request = new AbortController()
    cleanup(() => request.abort())
    busy.value = true
    error.value = ''
    try {
      const result = await listContests(page, drafts, request.signal)
      if (request.signal.aborted) return
      contests.value = result.records
      totalPages.value = Math.max(1, Math.ceil(result.total / result.pageSize))
    } catch (cause) {
      if (!request.signal.aborted) error.value = contestError(cause)
    } finally {
      if (!request.signal.aborted) busy.value = false
    }
  },
  { immediate: true },
)
</script>

<template>
  <section aria-labelledby="contest-list-heading">
    <div class="contest-list-heading">
      <h1 id="contest-list-heading">竞赛</h1>
      <RouterLink
        v-if="session.isAdmin"
        v-slot="{ href, navigate }"
        to="/admin/contests/new"
        custom
      >
        <NButton tag="a" :href="href" type="primary" @click="navigate">创建竞赛</NButton>
      </RouterLink>
    </div>
    <p v-if="busy" role="status">正在加载竞赛…</p>
    <div v-else-if="error" role="alert">
      <p>{{ error }}</p>
      <NButton @click="reload++">重试</NButton>
    </div>
    <p v-else-if="!contests.length" role="status">暂无竞赛。</p>
    <ul v-else class="contest-list">
      <li v-for="contest in contests" :key="contest.id">
        <div>
          <RouterLink :to="'/contests/' + contest.id">{{ contest.title }}</RouterLink>
          <div class="schedule">
            <time :datetime="contest.startTime">{{
              localTime.format(new Date(contest.startTime))
            }}</time>
            至
            <time :datetime="contest.endTime">{{
              localTime.format(new Date(contest.endTime))
            }}</time>
          </div>
        </div>
        <NTag
          :type="
            contest.state === 'FROZEN'
              ? 'warning'
              : contest.state === 'RUNNING'
                ? 'success'
                : 'default'
          "
        >
          {{ contestStateLabels[contest.state] }}
        </NTag>
      </li>
    </ul>
    <NPagination v-if="totalPages > 1" v-model:page="current" :page-count="totalPages" />
  </section>
</template>

<style scoped>
.contest-list-heading {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
}
.contest-list {
  padding: 0;
  list-style: none;
  border: 1px solid var(--oj-border);
  border-radius: 12px;
  background: var(--oj-surface);
}
.contest-list li {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 16px;
}
.contest-list li + li {
  border-top: 1px solid var(--oj-border);
}
.contest-list a {
  font-weight: 650;
  overflow-wrap: anywhere;
}
.schedule {
  margin-top: 6px;
  color: var(--oj-muted);
}
</style>
