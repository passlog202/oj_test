<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref, shallowRef } from 'vue'
import { onBeforeRouteLeave, useRouter } from 'vue-router'
import { NButton, NDynamicTags, NInput, NInputNumber, NSelect, NTag, useDialog } from 'naive-ui'
import {
  ArrowLeft,
  Check,
  ExternalLink,
  FileText,
  FlaskConical,
  Plus,
  Rocket,
  Save,
  Trash2,
} from '@lucide/vue'
import {
  createDraft,
  getDraft,
  offlineQuestion,
  publicationLabels,
  publishDraft,
  replaceCases,
  replaceDraft,
} from '../../api/admin'
import type { DraftCase, QuestionDraft, QuestionFields } from '../../api/admin'
import { RequestError } from '../../api/client'
import { difficultyOptions } from '../../api/questions'
import QuestionContent from '../../components/QuestionContent.vue'
import RequestReference from '../../components/RequestReference.vue'
import { useSessionStore } from '../../stores/session'

const props = defineProps<{ questionId?: string }>()
const router = useRouter()
const session = useSessionStore()
const dialog = useDialog()
const lifetime = new AbortController()
const snapshot = shallowRef<QuestionDraft>()
const review = shallowRef<QuestionDraft>()
const needsRead = ref(false)
const busy = ref(false)
const saved = ref('')
const section = ref<'statement' | 'cases'>('statement')

function switchSection(event: KeyboardEvent) {
  if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
  event.preventDefault()
  section.value =
    event.key === 'Home'
      ? 'statement'
      : event.key === 'End'
        ? 'cases'
        : section.value === 'statement'
          ? 'cases'
          : 'statement'
  document.getElementById(`draft-tab-${section.value}`)?.focus()
}

const error = ref('')
const traceId = ref<string>()
const blank: QuestionFields = { title: '', content: '', tags: [], difficulty: 0 }
const fields = reactive<QuestionFields>({ ...blank })
const timeLimitMs = ref<number | null>(1000)
const memoryLimitKiB = ref<number | null>(65536)
const cases = ref<(DraftCase & { key: number })[]>([])
let nextKey = 0
let leavingAfterCreate = false

function questionFields({ title, content, tags, difficulty }: QuestionFields): QuestionFields {
  return { title, content, tags: [...tags], difficulty }
}

function draftCases() {
  return cases.value.map(({ input, expectedOutput }) => ({ input, expectedOutput }))
}

const fieldsDirty = computed(
  () =>
    JSON.stringify(questionFields(fields)) !==
    JSON.stringify(questionFields(snapshot.value ?? blank)),
)
const casesDirty = computed(
  () =>
    timeLimitMs.value !== (snapshot.value?.timeLimitMs ?? 1000) ||
    memoryLimitKiB.value !== (snapshot.value?.memoryLimitKiB ?? 65536) ||
    JSON.stringify(draftCases()) !== JSON.stringify(snapshot.value?.cases ?? []),
)
const dirty = computed(() => fieldsDirty.value || casesDirty.value)
const locked = computed(() => busy.value || needsRead.value || !!review.value)

const statusTagType = {
  DRAFT: 'warning',
  PUBLISHED: 'success',
  OFFLINE: 'error',
} as const

function useSnapshot(data: QuestionDraft, preserveEdits = false) {
  const next = questionFields(data)
  const previous = snapshot.value
  if (preserveEdits && previous) {
    if (fields.title !== previous.title) next.title = fields.title
    if (fields.content !== previous.content) next.content = fields.content
    if (fields.difficulty !== previous.difficulty) next.difficulty = fields.difficulty
    if (JSON.stringify(fields.tags) !== JSON.stringify(previous.tags)) next.tags = [...fields.tags]
  }
  Object.assign(fields, next)
  if (!preserveEdits || !casesDirty.value) {
    timeLimitMs.value = data.timeLimitMs ?? 1000
    memoryLimitKiB.value = data.memoryLimitKiB ?? 65536
    cases.value = data.cases.map((row) => ({ ...row, key: nextKey++ }))
  }
  snapshot.value = data
  review.value = undefined
  needsRead.value = false
  error.value = ''
  traceId.value = undefined
}

function showError(cause: unknown) {
  traceId.value = cause instanceof RequestError ? cause.detail.traceId : undefined
  if (!(cause instanceof RequestError)) return '操作失败，请重试。'
  switch (cause.detail.reasonCode) {
    case 'DRAFT_NOT_PUBLISHABLE':
      return '草稿暂不可发布，请检查用例和运行限制。'
    case 'NEVER_PUBLISHED':
      return '题目尚未发布，无法下架。'
  }
  if (cause.status === 404) return '题目不存在，或已无法访问。'
  if (cause.status === 413) return '内容超过服务端大小限制。'
  return cause.message
}

async function readLatest() {
  if (!props.questionId) return
  try {
    const data = await getDraft(props.questionId, lifetime.signal)
    if (lifetime.signal.aborted) return
    if (snapshot.value && needsRead.value) {
      review.value = data
      needsRead.value = false
    } else {
      useSnapshot(data)
    }
  } catch (cause) {
    if (lifetime.signal.aborted) return
    const message = showError(cause)
    error.value = needsRead.value ? `读取服务器草稿失败。 ${message}` : message
  }
}

async function refresh() {
  if (busy.value) return
  busy.value = true
  try {
    await readLatest()
  } finally {
    busy.value = false
  }
}

type Operation = 'create' | 'fields' | 'cases' | 'publish' | 'offline'

async function write(operation: Operation) {
  if (locked.value) return
  const current = snapshot.value
  if (operation !== 'create' && !current) return
  if (operation === 'publish' && (dirty.value || !current?.caseCount)) return
  busy.value = true
  saved.value = ''
  error.value = ''
  traceId.value = undefined
  const signal = lifetime.signal
  try {
    if (operation === 'create') {
      const created = await createDraft(questionFields(fields), signal)
      if (signal.aborted) return
      leavingAfterCreate = true
      await router.replace(`/admin/questions/${created.questionId}/draft`)
      return
    }
    if (!current) return
    if (operation === 'fields') {
      const input = questionFields(fields)
      const result = await replaceDraft(current, input, signal)
      if (signal.aborted) return
      snapshot.value = { ...current, ...input, ...result }
      saved.value = '题面已保存。'
    } else if (operation === 'cases') {
      if (timeLimitMs.value === null || memoryLimitKiB.value === null) {
        error.value = '请输入时间和内存限制。'
        return
      }
      const input = {
        timeLimitMs: timeLimitMs.value,
        memoryLimitKiB: memoryLimitKiB.value,
        cases: draftCases(),
      }
      const result = await replaceCases(current, input, signal)
      if (signal.aborted) return
      snapshot.value = { ...current, ...input, ...result }
      saved.value = '用例与运行限制已保存。'
    } else {
      const result = await (operation === 'publish' ? publishDraft : offlineQuestion)(
        current,
        signal,
      )
      if (signal.aborted) return
      saved.value = operation === 'publish' ? '题目已发布。' : '题目已下架。'
      if (result.draftVersion !== current.draftVersion) {
        needsRead.value = true
        await readLatest()
      } else {
        snapshot.value = { ...current, ...result }
      }
    }
  } catch (cause) {
    if (signal.aborted) return
    error.value = showError(cause)
    const conflict =
      cause instanceof RequestError &&
      cause.status === 409 &&
      cause.detail.reasonCode !== 'DRAFT_NOT_PUBLISHABLE' &&
      cause.detail.reasonCode !== 'NEVER_PUBLISHED'
    const uncertain =
      cause instanceof RequestError && (cause.kind !== 'api' || (cause.status ?? 0) >= 500)
    if (current && (conflict || uncertain)) {
      error.value = conflict
        ? '草稿或发布版本已变化，请核对服务器版本。'
        : '写入结果待确认，请核对服务器版本。'
      needsRead.value = true
      await readLatest()
    } else if (operation === 'create' && uncertain) {
      error.value = '创建结果待确认。请先到题目管理列表核对，再决定是否重新创建。'
      needsRead.value = true
    }
  } finally {
    busy.value = false
  }
}

function confirmOffline() {
  dialog.warning({
    title: '下架题目',
    content: '题目将从公开题库移除，已有提交仍可查看。',
    positiveText: '确认下架',
    negativeText: '取消',
    onPositiveClick: () => write('offline'),
  })
}

onMounted(refresh)
onBeforeUnmount(() => lifetime.abort())
onBeforeRouteLeave(() => {
  if (leavingAfterCreate || !session.token || !dirty.value) return true
  return new Promise<boolean>((resolve) => {
    dialog.warning({
      title: '离开草稿编辑',
      content: '离开后，当前未保存的修改将丢失。',
      positiveText: '离开',
      negativeText: '继续编辑',
      onPositiveClick: () => resolve(true),
      onNegativeClick: () => resolve(false),
      onClose: () => resolve(false),
      onMaskClick: () => resolve(false),
      onEsc: () => resolve(false),
    })
  })
})
</script>

<template>
  <div class="draft-shell">
    <RouterLink class="back-link" to="/admin/questions">
      <ArrowLeft :size="14" aria-hidden="true" />
      <span>返回题目管理</span>
    </RouterLink>

    <header class="draft-header">
      <h1>{{ questionId ? '编辑题目草稿' : '新建题目' }}</h1>
      <div v-if="snapshot" class="metadata">
        <NTag round :bordered="false" :type="statusTagType[snapshot.publicationStatus]">
          {{ publicationLabels[snapshot.publicationStatus] }}
        </NTag>
        <span class="meta-pill record-id">题号 {{ snapshot.questionId }}</span>
        <span class="meta-pill record-id">草稿版本 {{ snapshot.draftVersion }}</span>
        <span class="meta-pill record-id">发布版本 {{ snapshot.publicationVersion }}</span>
        <span v-if="snapshot.publishedRevisionId" class="meta-pill record-id">
          发布快照 {{ snapshot.publishedRevisionId }}
        </span>
      </div>
    </header>

    <p v-if="saved" class="draft-saved-banner" role="status">
      <Check :size="15" aria-hidden="true" />
      <span>{{ saved }}</span>
    </p>

    <div v-if="error" role="alert">
      <p>{{ error }}</p>
      <RequestReference v-if="traceId" :trace-id="traceId" />
      <NButton
        v-if="questionId && !review && (!snapshot || needsRead)"
        :loading="busy"
        @click="refresh"
      >
        重新读取草稿
      </NButton>
    </div>

    <p v-if="busy && questionId && !snapshot" role="status">正在读取草稿…</p>

    <section v-if="review" class="editor-panel review-panel" aria-labelledby="review-heading">
      <h2 id="review-heading">核对服务器版本</h2>
      <p>
        服务器草稿版本 {{ review.draftVersion }}，发布版本 {{ review.publicationVersion }} ·
        {{ publicationLabels[review.publicationStatus] }}
      </p>
      <details class="preview-details">
        <summary>查看服务器草稿与用例</summary>
        <div class="preview-details-body">
          <p>
            {{ review.title }} · {{ difficultyOptions[review.difficulty].label }} ·
            {{ review.tags.join('、') }}
          </p>
          <pre>{{ review.content }}</pre>
          <p>
            {{ review.caseCount }} 条用例 · {{ review.timeLimitMs ?? '—' }} ms ·
            {{ review.memoryLimitKiB ?? '—' }} KiB
          </p>
          <details v-for="(row, index) in review.cases" :key="index" class="case-review-item">
            <summary>服务器用例 {{ index + 1 }}</summary>
            <p>输入</p>
            <pre>{{ row.input }}</pre>
            <p>预期输出</p>
            <pre>{{ row.expectedOutput }}</pre>
          </details>
        </div>
      </details>
      <div class="actions">
        <NButton type="primary" @click="useSnapshot(review, true)"
          >保留我的修改并采用新版本</NButton
        >
        <NButton @click="useSnapshot(review)">{{
          dirty ? '放弃本地修改并载入' : '载入服务器草稿'
        }}</NButton>
      </div>
    </section>

    <div
      v-if="snapshot"
      class="draft-tabs"
      role="tablist"
      aria-label="草稿编辑"
      @keydown="switchSection"
    >
      <NButton
        id="draft-tab-statement"
        role="tab"
        aria-controls="draft-panel-statement"
        :aria-selected="section === 'statement'"
        :tabindex="section === 'statement' ? 0 : -1"
        :type="section === 'statement' ? 'primary' : 'default'"
        @click="section = 'statement'"
      >
        <template #icon>
          <FileText :size="15" aria-hidden="true" />
        </template>
        题面
      </NButton>
      <NButton
        id="draft-tab-cases"
        role="tab"
        aria-controls="draft-panel-cases"
        :aria-selected="section === 'cases'"
        :tabindex="section === 'cases' ? 0 : -1"
        :type="section === 'cases' ? 'primary' : 'default'"
        @click="section = 'cases'"
      >
        <template #icon>
          <FlaskConical :size="15" aria-hidden="true" />
        </template>
        判题用例
      </NButton>
    </div>

    <div
      v-if="snapshot || !questionId"
      v-show="section === 'statement'"
      id="draft-panel-statement"
      :role="snapshot ? 'tabpanel' : undefined"
      :aria-labelledby="snapshot ? 'draft-tab-statement' : undefined"
    >
      <form
        v-if="snapshot || !questionId"
        class="editor-panel"
        @submit.prevent="write(questionId ? 'fields' : 'create')"
      >
        <div class="panel-heading">
          <h2>题面</h2>
          <NTag v-if="fieldsDirty" size="small" round type="warning" :bordered="false">未保存</NTag>
        </div>
        <div class="field-group">
          <label for="draft-title">标题</label>
          <NInput
            v-model:value="fields.title"
            size="large"
            placeholder="例如：[ABC176 - A] 输出整数"
            :disabled="locked"
            :input-props="{ id: 'draft-title' }"
          />
        </div>
        <div class="form-row">
          <div>
            <span id="draft-difficulty" class="field-label">难度</span>
            <NSelect
              v-model:value="fields.difficulty"
              size="large"
              :options="[...difficultyOptions]"
              aria-labelledby="draft-difficulty"
              :disabled="locked"
            />
          </div>
          <div>
            <span id="draft-tags" class="field-label">标签</span>
            <NDynamicTags
              v-model:value="fields.tags"
              :max="20"
              :disabled="locked"
              aria-labelledby="draft-tags"
            />
          </div>
        </div>
        <div class="field-group">
          <label for="draft-content">题面 Markdown</label>
          <NInput
            v-model:value="fields.content"
            type="textarea"
            :autosize="{ minRows: 8, maxRows: 24 }"
            :disabled="locked"
            :input-props="{ id: 'draft-content' }"
          />
        </div>
        <NButton type="primary" attr-type="submit" :disabled="locked || !fieldsDirty">
          <template #icon>
            <Save :size="15" aria-hidden="true" />
          </template>
          {{ questionId ? '保存题面' : '创建草稿' }}
        </NButton>
        <details v-if="fields.content.trim()" class="preview-details">
          <summary>预览题面</summary>
          <div class="preview-details-body">
            <QuestionContent :source="fields.content" />
          </div>
        </details>
      </form>
    </div>

    <div
      v-if="snapshot"
      v-show="section === 'cases'"
      id="draft-panel-cases"
      role="tabpanel"
      aria-labelledby="draft-tab-cases"
    >
      <form class="editor-panel" @submit.prevent="write('cases')">
        <div class="panel-heading">
          <h2>判题用例</h2>
          <NTag v-if="casesDirty" size="small" round type="warning" :bordered="false">未保存</NTag>
        </div>
        <div class="form-row">
          <div>
            <label for="draft-time" class="field-label">时间限制（ms）</label>
            <NInputNumber
              v-model:value="timeLimitMs"
              :min="1"
              :max="3000"
              :disabled="locked"
              :input-props="{ id: 'draft-time' }"
            />
          </div>
          <div>
            <label for="draft-memory" class="field-label">内存限制（KiB）</label>
            <NInputNumber
              v-model:value="memoryLimitKiB"
              :min="65536"
              :max="262144"
              :step="1024"
              :disabled="locked"
              :input-props="{ id: 'draft-memory' }"
            />
          </div>
        </div>

        <fieldset v-for="(row, index) in cases" :key="row.key" class="case-card">
          <legend>用例 {{ index + 1 }}</legend>
          <div class="form-row">
            <div>
              <label :for="`input-${row.key}`" class="field-label">输入</label>
              <NInput
                v-model:value="row.input"
                type="textarea"
                :autosize="{ minRows: 3, maxRows: 10 }"
                :disabled="locked"
                :input-props="{ id: `input-${row.key}` }"
              />
            </div>
            <div>
              <label :for="`output-${row.key}`" class="field-label">预期输出</label>
              <NInput
                v-model:value="row.expectedOutput"
                type="textarea"
                :autosize="{ minRows: 3, maxRows: 10 }"
                :disabled="locked"
                :input-props="{ id: `output-${row.key}` }"
              />
            </div>
          </div>
          <NButton
            size="small"
            type="error"
            secondary
            :disabled="locked"
            @click="cases.splice(index, 1)"
          >
            <template #icon>
              <Trash2 :size="13" aria-hidden="true" />
            </template>
            移除用例 {{ index + 1 }}
          </NButton>
        </fieldset>

        <div class="actions">
          <NButton
            :disabled="locked || cases.length >= 16"
            @click="cases.push({ key: nextKey++, input: '', expectedOutput: '' })"
          >
            <template #icon>
              <Plus :size="15" aria-hidden="true" />
            </template>
            添加用例
          </NButton>
          <NButton
            type="primary"
            attr-type="submit"
            :disabled="locked || !casesDirty || !cases.length"
          >
            <template #icon>
              <Save :size="15" aria-hidden="true" />
            </template>
            保存用例与限制
          </NButton>
        </div>
      </form>
    </div>

    <template v-if="snapshot">
      <section class="editor-panel publish-panel" aria-labelledby="publication-heading">
        <h2 id="publication-heading">发布管理</h2>
        <p v-if="dirty || !snapshot.caseCount" style="color: var(--oj-muted); font-size: 14px">
          保存题面及至少一条判题用例后即可发布。
        </p>
        <div class="actions">
          <NButton
            type="primary"
            :disabled="locked || dirty || !snapshot.caseCount"
            @click="write('publish')"
          >
            <template #icon>
              <Rocket :size="15" aria-hidden="true" />
            </template>
            {{ snapshot.publicationStatus === 'OFFLINE' ? '重新上架' : '发布草稿' }}
          </NButton>
          <NButton
            v-if="snapshot.publicationStatus === 'PUBLISHED'"
            type="error"
            secondary
            :disabled="locked"
            @click="confirmOffline"
          >
            下架题目
          </NButton>
          <RouterLink
            v-if="snapshot.publicationStatus === 'PUBLISHED'"
            :to="`/questions/${snapshot.questionId}`"
            class="view-public-link"
          >
            <span>查看公开题目</span>
            <ExternalLink :size="14" aria-hidden="true" />
          </RouterLink>
        </div>
      </section>
    </template>
  </div>
</template>

<style scoped>
.draft-shell {
  max-width: 980px;
}

.draft-header h1 {
  margin-bottom: 10px;
}

.metadata,
.actions,
.draft-tabs {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px 10px;
}

.draft-tabs {
  margin-top: 16px;
}

.meta-pill {
  padding: 2px 10px;
  border: 1px solid var(--oj-border);
  border-radius: 999px;
  background: var(--oj-surface);
  color: var(--oj-muted);
  font-size: 12px;
}

.draft-saved-banner {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 8px 14px;
  border-radius: 8px;
  background: var(--oj-success-bg);
  color: var(--oj-success);
  font-size: 13px;
  font-weight: 600;
}

.editor-panel {
  display: grid;
  justify-items: stretch;
  gap: 14px;
  padding: clamp(16px, 3vw, 24px);
  margin-block: 14px;
  background: var(--oj-glass);
  border: 1px solid var(--oj-glass-edge);
  border-radius: 14px;
  box-shadow: var(--oj-glass-shadow);
  backdrop-filter: blur(14px);
}

.editor-panel .n-button[type='submit'] {
  justify-self: start;
}

.panel-heading {
  display: flex;
  align-items: center;
  gap: 10px;
}

.editor-panel h2,
.editor-panel p {
  margin: 0;
}

.field-group {
  display: grid;
  gap: 6px;
}

.field-group label,
.field-label {
  color: var(--oj-muted);
  font-size: 13px;
  font-weight: 650;
}

.form-row {
  width: 100%;
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 13rem), 1fr));
  gap: 14px;
}

.form-row > div {
  display: grid;
  align-content: start;
  gap: 6px;
  min-width: 0;
}

.case-card {
  min-width: 0;
  width: 100%;
  margin: 0;
  padding: 14px;
  border: 1px solid var(--oj-border);
  border-radius: 12px;
  background: var(--oj-surface);
}

.case-card legend {
  padding-inline: 8px;
  color: var(--oj-link);
  font-size: 13px;
  font-weight: 700;
}

.case-card .n-button {
  margin-top: 12px;
}

.preview-details {
  width: 100%;
  border: 1px solid var(--oj-border);
  border-radius: 10px;
  background: var(--oj-surface);
}

.preview-details > summary {
  padding: 10px 14px;
  font-size: 14px;
  font-weight: 650;
  cursor: pointer;
}

.preview-details-body {
  padding: 0 14px 14px;
  border-top: 1px solid var(--oj-border);
}

.view-public-link {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-weight: 650;
  text-decoration: none;
}

pre {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

@media (max-width: 767px) {
  .actions {
    width: 100%;
  }

  .actions > .n-button {
    flex: 1 1 0;
  }

  .editor-panel .n-button[type='submit'] {
    width: 100%;
  }
}
</style>
