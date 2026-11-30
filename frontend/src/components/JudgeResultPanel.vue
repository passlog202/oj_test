<script setup lang="ts">
import { computed } from 'vue'
import { NProgress } from 'naive-ui'
import { CheckCircle2, Cpu, FileWarning, ListChecks, Timer } from '@lucide/vue'
import type { JudgeStatus } from '../api/judge'

const props = defineProps<{ result: NonNullable<JudgeStatus['judgeInfo']> }>()

const passPercent = computed(() => {
  if (!props.result.totalCount) return 0
  return Math.round((props.result.passedCount / props.result.totalCount) * 100)
})

const passedAll = computed(
  () => props.result.totalCount !== null && props.result.passedCount === props.result.totalCount,
)
</script>

<template>
  <section class="result-panel verdict-panel" aria-labelledby="judge-result-title">
    <div class="verdict-panel-header">
      <h2 id="judge-result-title">判题结果</h2>
      <span class="reason-pill" :class="{ 'is-pass': passedAll }">
        <CheckCircle2 v-if="passedAll" :size="14" aria-hidden="true" />
        <FileWarning v-else :size="14" aria-hidden="true" />
        <span>{{ result.reasonCode }} · {{ result.message }}</span>
      </span>
    </div>

    <div class="verdict-metrics">
      <div v-if="result.totalCount !== null" class="metric-card">
        <div class="metric-head">
          <ListChecks :size="16" aria-hidden="true" />
          <span>测试用例</span>
        </div>
        <div class="metric-value">通过用例 {{ result.passedCount }} / {{ result.totalCount }}</div>
        <NProgress
          type="line"
          :percentage="passPercent"
          :show-indicator="false"
          :status="passedAll ? 'success' : 'error'"
          :height="6"
          border-radius="999px"
        />
      </div>

      <div class="metric-card">
        <div class="metric-head">
          <Timer :size="16" aria-hidden="true" />
          <span>执行时间</span>
        </div>
        <div class="metric-value">
          最慢用例耗时 {{ result.time === null ? '未测得' : `${result.time} ms` }}
        </div>
      </div>

      <div class="metric-card">
        <div class="metric-head">
          <Cpu :size="16" aria-hidden="true" />
          <span>内存占用</span>
        </div>
        <div class="metric-value">
          峰值内存 {{ result.memory === null ? '未测得' : `${result.memory} KiB` }}
        </div>
      </div>
    </div>
  </section>
</template>

<style scoped>
.verdict-panel {
  display: grid;
  gap: 16px;
  padding: clamp(16px, 2.5vw, 24px);
  border-radius: 14px;
  background: var(--oj-glass);
  border: 1px solid var(--oj-glass-edge);
  box-shadow: var(--oj-glass-shadow);
}

.verdict-panel-header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.verdict-panel-header h2 {
  margin: 0;
  font-size: 17px;
}

.reason-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 5px 12px;
  border-radius: 999px;
  background: var(--oj-error-background);
  color: var(--oj-error);
  font-size: 13px;
  font-weight: 600;
}

.reason-pill.is-pass {
  background: var(--oj-success-bg);
  color: var(--oj-success);
}

.verdict-metrics {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 210px), 1fr));
  gap: 12px;
}

.metric-card {
  display: grid;
  align-content: start;
  gap: 8px;
  padding: 14px 16px;
  border: 1px solid var(--oj-border);
  border-radius: 12px;
  background: var(--oj-surface);
}

.metric-head {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--oj-muted);
  font-size: 12px;
  font-weight: 650;
}

.metric-value {
  font-size: 15px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}
</style>
