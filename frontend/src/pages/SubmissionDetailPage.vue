<script setup lang="ts">
import { computed } from 'vue'
import { NButton, useMessage } from 'naive-ui'
import { ArrowLeft, Copy, History, RefreshCw } from '@lucide/vue'
import JudgeResultPanel from '../components/JudgeResultPanel.vue'
import JudgeStatusBadge from '../components/JudgeStatusBadge.vue'
import RequestReference from '../components/RequestReference.vue'
import { useSubmissionPolling } from '../composables/useSubmissionPolling'
import { formatShanghaiDateTime } from '../utils/datetime'
import { languages } from '../utils/languages'

const props = defineProps<{ submitId: string }>()
const message = useMessage()
const { status, metadata, error, traceId, busy, canRefresh, refresh, windowExpired } =
  useSubmissionPolling(props.submitId)

const heroTone = computed(() => {
  const s = status.value?.status
  if (!s) return 'pending'
  if (s === 'ACCEPTED') return 'accepted'
  if (s === 'PENDING' || s === 'JUDGING') return 'pending'
  return 'error'
})

async function copySubmitId() {
  try {
    await navigator.clipboard.writeText(props.submitId)
    message.success('已复制提交编号')
  } catch {
    message.error('复制失败，请手动复制提交编号')
  }
}
</script>

<template>
  <div class="submission-detail-nav">
    <RouterLink
      class="back-link"
      :to="metadata?.contestId ? '/contests/' + metadata.contestId : '/questions'"
    >
      <ArrowLeft :size="14" aria-hidden="true" />
      <span>{{ metadata?.contestId ? '返回竞赛' : '返回题库' }}</span>
    </RouterLink>
    <RouterLink class="back-link" to="/submissions">
      <History :size="14" aria-hidden="true" />
      <span>查看提交列表</span>
    </RouterLink>
  </div>

  <div class="submission-detail-shell">
    <section class="submission-hero" :class="`tone-${heroTone}`">
      <div class="submission-hero-top">
        <div class="submission-hero-title">
          <h1>提交详情</h1>
          <div class="submission-id-row">
            <span class="record-id">提交编号 {{ submitId }}</span>
            <button
              type="button"
              class="sample-copy"
              aria-label="复制提交编号"
              @click="copySubmitId"
            >
              <Copy :size="12" aria-hidden="true" />
              <span>复制</span>
            </button>
          </div>
        </div>
        <div class="submission-status-box" aria-live="polite">
          <JudgeStatusBadge v-if="status" :status="status.status" />
          <span v-else class="status-text">
            {{ busy ? '正在查询…' : error ? '查询失败' : '等待查询' }}
          </span>
        </div>
      </div>

      <p v-if="metadata" class="submission-meta-line">
        <RouterLink
          :to="
            metadata.contestId
              ? `/contests/${metadata.contestId}/questions/${metadata.questionId}`
              : '/questions/' + metadata.questionId
          "
          class="meta-question-link"
        >
          题目 {{ metadata.questionId }}
        </RouterLink>
        · {{ languages[metadata.language].label }} ·
        {{ formatShanghaiDateTime(metadata.createdAt) }}（上海时间）
      </p>

      <div class="submission-hero-actions">
        <NButton type="primary" secondary :disabled="!canRefresh" @click="refresh">
          <template #icon>
            <RefreshCw :size="15" aria-hidden="true" />
          </template>
          刷新结果
        </NButton>
        <span v-if="windowExpired && !status?.judgeInfo" class="expired-hint">
          自动查询已结束，可以手动刷新结果。
        </span>
      </div>
    </section>

    <JudgeResultPanel v-if="status?.judgeInfo" :result="status.judgeInfo" />

    <p v-if="error" role="alert">{{ error }}</p>

    <div v-if="traceId" class="trace-box">
      <RequestReference :trace-id="traceId" />
    </div>
  </div>
</template>

<style scoped>
.submission-detail-nav {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
}

.submission-detail-shell {
  display: grid;
  gap: 16px;
  max-width: 960px;
}

.submission-hero {
  display: grid;
  gap: 14px;
  padding: clamp(18px, 3vw, 28px);
  border: 1px solid var(--oj-glass-edge);
  border-inline-start: 5px solid var(--oj-link);
  border-radius: 14px;
  background: var(--oj-glass);
  box-shadow: var(--oj-glass-shadow);
  backdrop-filter: blur(14px);
}

.submission-hero.tone-accepted {
  border-inline-start-color: var(--oj-success);
}

.submission-hero.tone-error {
  border-inline-start-color: var(--oj-error);
}

.submission-hero-top {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
}

.submission-hero-title h1 {
  margin: 0 0 6px;
}

.submission-id-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  color: var(--oj-muted);
}

.submission-status-box {
  display: flex;
  align-items: center;
}

.status-text {
  font-weight: 600;
  color: var(--oj-muted);
}

.submission-meta-line {
  margin: 0;
  padding: 10px 14px;
  border: 1px solid var(--oj-border);
  border-radius: 10px;
  background: var(--oj-surface);
  color: var(--oj-muted);
  font-size: 14px;
}

.meta-question-link {
  font-weight: 700;
  text-decoration: none;
}

.meta-question-link:hover {
  text-decoration: underline;
}

.submission-hero-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 12px;
}

.expired-hint {
  color: var(--oj-muted);
  font-size: 13px;
}

.trace-box {
  padding: 12px 16px;
  border: 1px solid var(--oj-border);
  border-radius: 10px;
  background: var(--oj-surface);
}

.trace-box p {
  margin: 0;
}
</style>
