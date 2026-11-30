<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue'
import { NButton, NSelect } from 'naive-ui'
import { useRouter } from 'vue-router'
import { ArrowLeft, Clock, Cpu } from '@lucide/vue'
import {
  contestError,
  getContest,
  getContestStatement,
  type ContestDetail,
  type ContestStatement,
} from '../../api/contests'
import { listLanguages } from '../../api/judge'
import QuestionContent from '../../components/QuestionContent.vue'
import SourceEditor from '../../components/SourceEditor.vue'
import RequestReference from '../../components/RequestReference.vue'
import { useSubmitCode } from '../../composables/useSubmitCode'
import type { LanguageCode } from '../../utils/languages'
import { formatMemoryLimit, formatTimeLimit } from '../../utils/questionMeta'

const { contestId, questionId } = defineProps<{ contestId: string; questionId: string }>()
const router = useRouter()
const controller = new AbortController()
const statement = ref<ContestStatement>()
const contest = ref<ContestDetail>()
const source = ref('')
const language = ref<LanguageCode>()
const choices = ref<{ label: string; value: LanguageCode }[]>([])
const error = ref('')
const languageError = ref('')
const loading = ref(true)
const submitting = useSubmitCode(questionId, source, language, contestId)
const { canSubmit, bytes, busy, acceptedId, traceId, error: submitError } = submitting
const canParticipate = computed(() => {
  const data = contest.value
  return data?.joined && (data.contest.state === 'RUNNING' || data.contest.state === 'FROZEN')
})
onBeforeUnmount(() => controller.abort())

async function loadLanguages() {
  languageError.value = ''
  try {
    const available = await listLanguages(controller.signal)
    if (controller.signal.aborted) return
    choices.value = available.map(({ code, displayName }) => ({ value: code, label: displayName }))
    if (!choices.value.some((option) => option.value === language.value))
      language.value = choices.value[0]?.value
  } catch (cause) {
    if (!controller.signal.aborted) languageError.value = contestError(cause)
  }
}

async function load() {
  loading.value = true
  error.value = ''
  try {
    const [problem, detail] = await Promise.all([
      getContestStatement(contestId, questionId, controller.signal),
      getContest(contestId, controller.signal),
    ])
    if (controller.signal.aborted) return
    statement.value = problem
    contest.value = detail
    if (canParticipate.value) void loadLanguages()
  } catch (cause) {
    if (!controller.signal.aborted) error.value = contestError(cause)
  } finally {
    loading.value = false
  }
}

async function submit() {
  const id = await submitting.submit()
  if (id && !controller.signal.aborted) await router.push('/submissions/' + id).catch(() => {})
}

void load()
</script>

<template>
  <section>
    <RouterLink class="back-link" :to="'/contests/' + contestId">
      <ArrowLeft :size="14" aria-hidden="true" />
      <span>返回竞赛</span>
    </RouterLink>
    <p v-if="loading" role="status">正在加载题面…</p>
    <div v-if="error" role="alert">
      <p>{{ error }}</p>
      <NButton @click="load">重试</NButton>
    </div>
    <div v-if="statement" class="problem">
      <article class="contest-statement-card">
        <h1>{{ statement.title }}</h1>
        <div class="contest-limits">
          <span class="contest-limit-pill">
            <Clock :size="13" aria-hidden="true" />
            时间限制 {{ formatTimeLimit(statement.timeLimitMs) }}
          </span>
          <span class="contest-limit-pill">
            <Cpu :size="13" aria-hidden="true" />
            内存限制 {{ formatMemoryLimit(statement.memoryLimitKiB) }}
          </span>
        </div>
        <QuestionContent :source="statement.content" :strip-meta="true" />
      </article>
      <section v-if="canParticipate" class="workspace" aria-labelledby="submit-heading">
        <h2 id="submit-heading">提交竞赛代码</h2>
        <div v-if="languageError" role="alert">
          <p>{{ languageError }}</p>
          <NButton @click="loadLanguages">重新加载语言</NButton>
        </div>
        <template v-else-if="language">
          <NSelect
            v-model:value="language"
            :options="choices"
            aria-label="编程语言"
            :disabled="busy"
          />
          <SourceEditor
            :key="contestId + '-' + questionId"
            v-model="source"
            :question-id="questionId"
            :language="language"
          />
          <div class="filter-actions">
            <NButton type="primary" :disabled="!canSubmit" :loading="busy" @click="submit">
              提交代码
            </NButton>
            <span>{{ bytes }} / 65,536 字节</span>
          </div>
          <p v-if="submitError" role="alert">{{ submitError }}</p>
          <RequestReference v-if="traceId" :trace-id="traceId" />
          <RouterLink v-if="acceptedId" :to="'/submissions/' + acceptedId">查看提交结果</RouterLink>
        </template>
        <p v-else role="status">暂无可用语言。</p>
      </section>
      <p
        v-else-if="
          contest &&
          !contest.joined &&
          (contest.contest.state === 'RUNNING' || contest.contest.state === 'FROZEN')
        "
      >
        请返回竞赛页报名后提交。
      </p>
    </div>
  </section>
</template>

<style scoped>
.problem {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: 24px;
  margin-top: 8px;
}

.contest-statement-card,
.workspace {
  padding: clamp(16px, 2.2vw, 24px);
  border: 1px solid var(--oj-glass-edge);
  border-radius: 14px;
  background: var(--oj-glass);
  box-shadow: var(--oj-glass-shadow);
  backdrop-filter: blur(14px);
}

.contest-statement-card h1 {
  margin-bottom: 10px;
}

.contest-limits {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-bottom: 16px;
  padding-bottom: 12px;
  border-bottom: 1px solid var(--oj-border);
}

.contest-limit-pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 3px 10px;
  border: 1px solid var(--oj-border);
  border-radius: 999px;
  background: var(--oj-subtle);
  color: var(--oj-muted);
  font-size: 12px;
  font-weight: 600;
}

.workspace {
  display: grid;
  align-content: start;
  gap: 12px;
}

.workspace h2 {
  margin: 0;
}

.filter-actions {
  align-items: center;
}

@media (max-width: 900px) {
  .problem {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
