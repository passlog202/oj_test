<script setup lang="ts">
import { NButton, NSkeleton, NSplit, useMessage } from 'naive-ui'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import {
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clock,
  Code2,
  Columns2,
  Copy,
  Cpu,
  ExternalLink,
  FileCode2,
  FlaskConical,
  History,
  Maximize2,
  Minus,
  Plus,
  RotateCcw,
  Send,
  Terminal,
} from '@lucide/vue'
import { listLanguages, listMySubmissions } from '../api/judge'
import { getQuestion } from '../api/questions'
import JudgeStatusBadge from '../components/JudgeStatusBadge.vue'
import QuestionContent from '../components/QuestionContent.vue'
import RequestReference from '../components/RequestReference.vue'
import SourceEditor from '../components/SourceEditor.vue'
import { useResponsive } from '../composables/useResponsive'
import { rememberAcceptance } from '../composables/useSubmissionPolling'
import { useSubmitCode } from '../composables/useSubmitCode'
import { formatShanghaiDateTime } from '../utils/datetime'
import { languages, type LanguageCode } from '../utils/languages'
import {
  LAST_VISITED_QUESTION_KEY,
  QUESTION_NAV_CONTEXT_KEY,
  cleanQuestionTags,
  extractSourceUrl,
  formatMemoryLimit,
  formatTimeLimit,
  splitQuestionTitle,
} from '../utils/questionMeta'
import { readQuestionSamples } from '../utils/questionSamples'

const LANG_STORAGE_KEY = 'oj-lang'
const FONT_SIZE_STORAGE_KEY = 'oj-editor-font-size'

const props = defineProps<{ questionId: string }>()
const router = useRouter()
const { isMobile } = useResponsive()
const controller = new AbortController()
const question = ref<Awaited<ReturnType<typeof getQuestion>>>()
const samples = computed(() => readQuestionSamples(question.value?.content ?? ''))
const message = useMessage()

const parsedTitle = computed(() => splitQuestionTitle(question.value?.title ?? ''))
const cleanTags = computed(() => cleanQuestionTags(question.value?.tags ?? []))
const sourceUrl = computed(() => extractSourceUrl(question.value?.content ?? ''))

const passRateLabel = computed(() => {
  const q = question.value
  if (!q || !q.submitNum) return null
  return `${((q.acceptedNum / q.submitNum) * 100).toFixed(1)}%`
})

const difficultyLabel = computed(() => {
  const d = question.value?.difficulty
  if (d === 0) return { text: '简单', cls: 'is-easy' }
  if (d === 1) return { text: '中等', cls: 'is-medium' }
  if (d === 2) return { text: '困难', cls: 'is-hard' }
  return null
})

// Prev / Next Question Navigation Context
const navNeighbors = computed(() => {
  try {
    const raw = sessionStorage.getItem(QUESTION_NAV_CONTEXT_KEY)
    if (raw) {
      const items = JSON.parse(raw) as Array<{ id: string; title: string }>
      const idx = items.findIndex((item) => item.id === props.questionId)
      if (idx !== -1) {
        return {
          prev: idx > 0 ? items[idx - 1] : null,
          next: idx + 1 < items.length ? items[idx + 1] : null,
          position: `${idx + 1} / ${items.length}`,
        }
      }
    }
  } catch {
    // Fallback to numeric neighbor IDs.
  }
  const num = Number(props.questionId)
  if (Number.isSafeInteger(num) && num > 0) {
    return {
      prev: num > 1 ? { id: String(num - 1), title: `题目 #${num - 1}` } : null,
      next: { id: String(num + 1), title: `题目 #${num + 1}` },
      position: `#${props.questionId}`,
    }
  }
  return { prev: null, next: null, position: `#${props.questionId}` }
})

const mobileTab = ref<'statement' | 'code' | 'samples'>('statement')
const desktopMode = ref<'split' | 'statement' | 'code'>('split')
const consoleTab = ref<'samples' | 'scratch' | 'history'>('samples')
const splitSize = ref(0.46)
const samplesCollapsed = ref(false)
function openConsoleTab(tab: 'samples' | 'scratch' | 'history') {
  consoleTab.value = tab
  samplesCollapsed.value = false
}
const sourceEditorRef = ref<{ insertSnippet?: (snippet: string) => void }>()

function readStoredFontSize(): number {
  try {
    const raw = Number(localStorage.getItem(FONT_SIZE_STORAGE_KEY))
    if (Number.isInteger(raw) && raw >= 12 && raw <= 20) return raw
  } catch {
    // Ignore storage error.
  }
  return 14
}

const editorFontSize = ref(readStoredFontSize())
function adjustFontSize(delta: number) {
  const next = Math.max(12, Math.min(20, editorFontSize.value + delta))
  editorFontSize.value = next
  try {
    localStorage.setItem(FONT_SIZE_STORAGE_KEY, String(next))
  } catch {
    // Ignore storage error.
  }
}

const quickSymbols = [
  { label: 'Tab', value: '    ' },
  { label: '{ }', value: '{}' },
  { label: '( )', value: '()' },
  { label: '[ ]', value: '[]' },
  { label: ';', value: ';' },
  { label: '" "', value: '""' },
  { label: '=', value: ' = ' },
  { label: '->', value: ' -> ' },
]

async function copySample(text: string, label = '已复制样例') {
  try {
    await navigator.clipboard.writeText(text)
    message.success(label)
  } catch {
    message.error('复制失败，请选中样例文本后手动复制')
  }
}

const selectedSample = ref(0)
const sample = computed(() => samples.value[selectedSample.value])

// Custom Scratchpad Testcase State
const customInput = ref('')
const customExpected = ref('')

watch(
  samples,
  (list) => {
    selectedSample.value = 0
    if (list[0] && !customInput.value) {
      customInput.value = list[0].input ?? ''
      customExpected.value = list[0].output ?? ''
    }
  },
  { immediate: true },
)

function fillScratchFromSample(index: number) {
  const target = samples.value[index]
  if (!target) return
  customInput.value = target.input ?? ''
  customExpected.value = target.output ?? ''
  consoleTab.value = 'scratch'
}

// Lazy-loaded Recent Submissions Tab
const recentSubmissions = ref<Awaited<ReturnType<typeof listMySubmissions>>['records']>([])
const loadingHistory = ref(false)
const historyLoaded = ref(false)

async function loadHistory() {
  loadingHistory.value = true
  try {
    const res = await listMySubmissions(1, controller.signal, { questionId: props.questionId })
    if (!controller.signal.aborted) {
      recentSubmissions.value = res.records.slice(0, 5)
      historyLoaded.value = true
    }
  } catch {
    // Non-fatal in console tab.
  } finally {
    if (!controller.signal.aborted) loadingHistory.value = false
  }
}

watch(consoleTab, (tab) => {
  if (tab === 'history' && !historyLoaded.value) {
    void loadHistory()
  }
})

// Persistent Language & Code Drafts (F-11d & F-11e)
function draftStorageKey(qid: string, lang: LanguageCode) {
  return `oj-draft:${qid}:${lang}`
}

function readStoredDraft(qid: string, lang: LanguageCode): string | null {
  try {
    return localStorage.getItem(draftStorageKey(qid, lang))
  } catch {
    return null
  }
}

function writeStoredDraft(qid: string, lang: LanguageCode, content: string) {
  try {
    const key = draftStorageKey(qid, lang)
    if (!content || content === languages[lang].template) {
      localStorage.removeItem(key)
    } else {
      localStorage.setItem(key, content)
    }
  } catch {
    // Ignore quota failures.
  }
}

function readPreferredLanguage(): LanguageCode | null {
  try {
    const raw = localStorage.getItem(LANG_STORAGE_KEY)
    if (raw && raw in languages) return raw as LanguageCode
  } catch {
    // Ignore storage error.
  }
  return null
}

function writePreferredLanguage(lang: LanguageCode) {
  try {
    localStorage.setItem(LANG_STORAGE_KEY, lang)
  } catch {
    // Ignore storage error.
  }
}

const language = ref<LanguageCode>()
const directory = ref<Awaited<ReturnType<typeof listLanguages>>>([])
const languageError = ref('')
const loadingLanguages = ref(false)
const drafts = new Map<LanguageCode, string>()
const code = ref('')
let draftSaveTimer: ReturnType<typeof setTimeout> | undefined

watch(
  language,
  (selected, previous) => {
    if (previous) {
      drafts.set(previous, code.value)
      writeStoredDraft(props.questionId, previous, code.value)
    }
    if (selected) {
      writePreferredLanguage(selected)
      code.value =
        drafts.get(selected) ??
        readStoredDraft(props.questionId, selected) ??
        languages[selected].template
    }
  },
  { flush: 'sync' },
)

watch(code, (nextCode) => {
  const currentLang = language.value
  if (!currentLang) return
  drafts.set(currentLang, nextCode)
  clearTimeout(draftSaveTimer)
  draftSaveTimer = setTimeout(() => {
    writeStoredDraft(props.questionId, currentLang, nextCode)
  }, 500)
})

const hasSavedDraft = computed(() => {
  const lang = language.value
  if (!lang) return false
  return Boolean(code.value && code.value !== languages[lang].template)
})

const enabledLanguage = computed(() =>
  directory.value.some(({ code: itemCode }) => itemCode === language.value)
    ? language.value
    : undefined,
)

async function loadLanguages() {
  loadingLanguages.value = true
  languageError.value = ''
  try {
    directory.value = await listLanguages(controller.signal)
    if (!language.value) {
      const saved = readPreferredLanguage()
      const savedAvailable = saved
        ? directory.value.find(({ code: itemCode }) => itemCode === saved)?.code
        : undefined
      language.value =
        savedAvailable ??
        directory.value.find(({ code: itemCode }) => itemCode === 'java')?.code ??
        directory.value.find(({ code: itemCode }) => itemCode === 'cpp')?.code ??
        directory.value[0]?.code
    }
  } catch (cause) {
    directory.value = []
    languageError.value = cause instanceof Error ? cause.message : '语言目录加载失败'
  } finally {
    loadingLanguages.value = false
  }
}

const loadError = ref('')
const {
  bytes,
  busy,
  error,
  traceId,
  acceptedId,
  retry,
  canSubmit,
  languageUnavailable,
  submit: send,
} = useSubmitCode(props.questionId, code, language)

function resetTemplate() {
  if (!language.value) return
  code.value = languages[language.value].template
  drafts.set(language.value, code.value)
  writeStoredDraft(props.questionId, language.value, code.value)
  message.info('已恢复默认代码模板')
}

function insertQuickSymbol(snippet: string) {
  sourceEditorRef.value?.insertSnippet?.(snippet)
}

function focusStatement() {
  if (desktopMode.value === 'code') desktopMode.value = 'split'
  document.getElementById('statement-heading')?.scrollIntoView({ behavior: 'smooth' })
}

async function load() {
  loadError.value = ''
  try {
    const loaded = await getQuestion(props.questionId, controller.signal)
    question.value = loaded
    try {
      localStorage.setItem(
        LAST_VISITED_QUESTION_KEY,
        JSON.stringify({ id: props.questionId, title: loaded.title, updatedAt: Date.now() }),
      )
    } catch {
      // Ignore storage failure.
    }
  } catch (e) {
    loadError.value = e instanceof Error ? e.message : '加载失败'
  }
}

function handleWorkbenchKeydown(event: KeyboardEvent) {
  if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
    if (canSubmit.value && enabledLanguage.value && !loadingLanguages.value) {
      event.preventDefault()
      void submit()
    }
  }
}

onMounted(() => {
  void load()
  void loadLanguages()
  window.addEventListener('keydown', handleWorkbenchKeydown)
})

onBeforeUnmount(() => {
  clearTimeout(draftSaveTimer)
  if (language.value) {
    writeStoredDraft(props.questionId, language.value, code.value)
  }
  window.removeEventListener('keydown', handleWorkbenchKeydown)
  controller.abort()
})

async function submit() {
  if (!enabledLanguage.value || loadingLanguages.value) return
  if (language.value) {
    writeStoredDraft(props.questionId, language.value, code.value)
  }
  const submitId = await send()
  if (languageUnavailable.value) await loadLanguages()
  if (!submitId || controller.signal.aborted) return
  rememberAcceptance(submitId)
  await router.push('/submissions/' + submitId).catch(() => {})
}
</script>

<template>
  <div class="workbench-topbar">
    <div class="workbench-topbar-left">
      <RouterLink class="back-link workbench-back" to="/questions">
        <ArrowLeft :size="14" aria-hidden="true" />
        <span>返回题库</span>
      </RouterLink>

      <div class="problem-stepper" role="group" aria-label="相邻题目切换">
        <RouterLink
          v-if="navNeighbors.prev"
          :to="`/questions/${navNeighbors.prev.id}`"
          class="stepper-btn"
          :title="`上一题：${navNeighbors.prev.title}`"
          aria-label="上一题"
        >
          <ChevronLeft :size="15" aria-hidden="true" />
          <span v-if="!isMobile">上一题</span>
        </RouterLink>
        <span v-else class="stepper-btn is-disabled" aria-disabled="true">
          <ChevronLeft :size="15" aria-hidden="true" />
          <span v-if="!isMobile">上一题</span>
        </span>

        <span class="stepper-pos">{{ navNeighbors.position }}</span>

        <RouterLink
          v-if="navNeighbors.next"
          :to="`/questions/${navNeighbors.next.id}`"
          class="stepper-btn"
          :title="`下一题：${navNeighbors.next.title}`"
          aria-label="下一题"
        >
          <span v-if="!isMobile">下一题</span>
          <ChevronRight :size="15" aria-hidden="true" />
        </RouterLink>
        <span v-else class="stepper-btn is-disabled" aria-disabled="true">
          <span v-if="!isMobile">下一题</span>
          <ChevronRight :size="15" aria-hidden="true" />
        </span>
      </div>
    </div>

    <div v-if="question && !isMobile" class="workbench-topbar-right">
      <RouterLink class="topbar-history-link" :to="`/submissions?questionId=${questionId}`">
        <History :size="14" aria-hidden="true" />
        <span>本题提交记录</span>
      </RouterLink>

      <div class="workbench-mode-switch" role="group" aria-label="视图模式">
        <button
          type="button"
          class="mode-btn"
          :class="{ 'is-active': desktopMode === 'split' }"
          @click="desktopMode = 'split'"
        >
          <Columns2 :size="14" aria-hidden="true" />
          <span>分栏</span>
        </button>
        <button
          type="button"
          class="mode-btn"
          :class="{ 'is-active': desktopMode === 'statement' }"
          @click="desktopMode = 'statement'"
        >
          <BookOpen :size="14" aria-hidden="true" />
          <span>题面</span>
        </button>
        <button
          type="button"
          class="mode-btn"
          :class="{ 'is-active': desktopMode === 'code' }"
          @click="desktopMode = 'code'"
        >
          <Maximize2 :size="14" aria-hidden="true" />
          <span>专注编码</span>
        </button>
      </div>
    </div>
  </div>

  <p v-if="loadError" role="alert">
    {{ loadError }} <NButton size="small" @click="load">重试</NButton>
  </p>

  <template v-else-if="question">
    <!-- Desktop Workbench -->
    <div v-if="!isMobile" class="desktop-workbench">
      <NSplit
        v-if="desktopMode === 'split'"
        v-model:size="splitSize"
        direction="horizontal"
        :min="0.28"
        :max="0.72"
        :resize-trigger-size="12"
        class="workbench-split"
      >
        <template #1>
          <section class="statement-pane" aria-labelledby="statement-heading" tabindex="0">
            <div class="statement-header-meta">
              <span class="record-id">#{{ question.questionId }}</span>
              <span v-if="parsedTitle.code" class="source-pill">{{ parsedTitle.code }}</span>
              <span v-if="difficultyLabel" class="difficulty-chip" :class="difficultyLabel.cls">
                {{ difficultyLabel.text }}
              </span>
              <a
                v-if="sourceUrl"
                :href="sourceUrl"
                target="_blank"
                rel="noopener noreferrer"
                class="original-problem-link"
              >
                <span>查看原题</span>
                <ExternalLink :size="12" aria-hidden="true" />
              </a>
            </div>

            <h1 id="statement-heading">{{ parsedTitle.name }}</h1>

            <div class="problem-limits">
              <span class="limit-pill" :title="`原始值：${question.timeLimitMs} ms`">
                <Clock :size="13" aria-hidden="true" />
                时间限制 {{ formatTimeLimit(question.timeLimitMs) }}
              </span>
              <span class="limit-pill" :title="`原始值：${question.memoryLimitKiB} KiB`">
                <Cpu :size="13" aria-hidden="true" />
                内存限制 {{ formatMemoryLimit(question.memoryLimitKiB) }}
              </span>
              <span v-if="passRateLabel" class="limit-pill"> 通过率 {{ passRateLabel }} </span>
              <RouterLink
                v-for="tag in cleanTags.slice(0, 4)"
                :key="tag"
                :to="{ path: '/questions', query: { tag } }"
                class="topic-link"
              >
                {{ tag }}
              </RouterLink>
            </div>

            <QuestionContent :source="question.content" :strip-meta="true" />
          </section>
        </template>

        <template #resize-trigger>
          <div class="split-handle" aria-hidden="true">
            <span class="split-handle-grip"></span>
          </div>
        </template>

        <template #2>
          <section class="source-pane" aria-labelledby="source-heading">
            <div class="source-toolbar">
              <div class="source-heading-group">
                <Code2 :size="16" aria-hidden="true" />
                <h2 id="source-heading">代码工作台</h2>
              </div>
              <div class="source-actions">
                <select
                  v-model="language"
                  aria-label="编程语言"
                  :disabled="busy || loadingLanguages || !directory.length"
                >
                  <option v-if="!language" :value="undefined" disabled>选择编程语言</option>
                  <option v-if="language && !enabledLanguage" :value="language" disabled>
                    {{ languages[language].label }}（不可用）
                  </option>
                  <option v-for="item in directory" :key="item.code" :value="item.code">
                    {{ item.displayName }} · {{ item.toolchainVersion }}
                  </option>
                </select>

                <div class="font-size-group" role="group" aria-label="编辑器字号">
                  <button
                    type="button"
                    class="font-btn"
                    title="减小字号"
                    aria-label="减小字号"
                    :disabled="editorFontSize <= 12"
                    @click="adjustFontSize(-1)"
                  >
                    <Minus :size="12" aria-hidden="true" />
                  </button>
                  <span class="font-size-val">{{ editorFontSize }}px</span>
                  <button
                    type="button"
                    class="font-btn"
                    title="增大字号"
                    aria-label="增大字号"
                    :disabled="editorFontSize >= 20"
                    @click="adjustFontSize(1)"
                  >
                    <Plus :size="12" aria-hidden="true" />
                  </button>
                </div>

                <NButton
                  size="small"
                  secondary
                  :disabled="busy || !language"
                  title="恢复默认代码模板"
                  @click="resetTemplate"
                >
                  <template #icon>
                    <RotateCcw :size="13" aria-hidden="true" />
                  </template>
                  重置
                </NButton>

                <NButton
                  class="submit-button"
                  type="primary"
                  title="快捷键：Ctrl/⌘ + Enter"
                  :disabled="!canSubmit || !enabledLanguage || loadingLanguages"
                  @click="submit"
                >
                  <template #icon>
                    <Send :size="14" aria-hidden="true" />
                  </template>
                  {{ busy ? '提交中…' : retry ? '重试本次提交' : '提交代码' }}
                  <kbd v-if="!busy && !retry" class="submit-kbd" aria-hidden="true">⌘↵</kbd>
                </NButton>
              </div>
            </div>

            <div class="source-body">
              <p v-if="loadingLanguages" class="editor-notice" role="status">正在加载可用语言…</p>
              <p v-else-if="!directory.length" class="editor-notice" role="status">
                {{ languageError || '当前没有可用的编程语言' }}
                <NButton size="small" @click="loadLanguages">重新加载</NButton>
              </p>
              <SourceEditor
                v-if="language"
                ref="sourceEditorRef"
                :key="language"
                v-model="code"
                :question-id="questionId"
                :language="language"
                :font-size="editorFontSize"
              />
            </div>

            <div class="source-footer">
              <span v-if="language" class="entry-file-badge">
                <FileCode2 :size="13" aria-hidden="true" />
                入口文件 <code>{{ languages[language].file }}</code>
              </span>
              <span v-if="hasSavedDraft" class="draft-saved-badge">
                <CheckCircle2 :size="12" aria-hidden="true" />
                本地草稿已保存
              </span>
              <span :class="{ 'bytes-over': bytes > 65536 }"> {{ bytes }} / 65,536 字节 </span>
            </div>

            <div v-if="error || traceId || acceptedId" class="submission-feedback">
              <p v-if="error" role="alert">{{ error }}</p>
              <RequestReference v-if="traceId" :trace-id="traceId" />
              <RouterLink v-if="acceptedId" :to="'/submissions/' + acceptedId">
                查看已受理的提交
              </RouterLink>
            </div>

            <!-- Bottom Testcase & Console Panel -->
            <section
              class="sample-panel"
              :class="{ 'is-collapsed': samplesCollapsed }"
              aria-label="样例输入输出"
            >
              <div class="sample-toolbar">
                <div class="console-tabs" role="tablist" aria-label="控制台面板">
                  <button
                    type="button"
                    role="tab"
                    class="console-tab-btn"
                    :aria-selected="consoleTab === 'samples'"
                    :class="{ 'is-active': consoleTab === 'samples' }"
                    @click="openConsoleTab('samples')"
                  >
                    <FlaskConical :size="14" aria-hidden="true" />
                    <span>样例用例 ({{ samples.length }})</span>
                  </button>
                  <button
                    type="button"
                    role="tab"
                    class="console-tab-btn"
                    :aria-selected="consoleTab === 'scratch'"
                    :class="{ 'is-active': consoleTab === 'scratch' }"
                    @click="openConsoleTab('scratch')"
                  >
                    <Terminal :size="14" aria-hidden="true" />
                    <span>自测草稿</span>
                  </button>
                  <button
                    type="button"
                    role="tab"
                    class="console-tab-btn"
                    :aria-selected="consoleTab === 'history'"
                    :class="{ 'is-active': consoleTab === 'history' }"
                    @click="openConsoleTab('history')"
                  >
                    <History :size="14" aria-hidden="true" />
                    <span>最近提交</span>
                  </button>
                </div>

                <div class="sample-toolbar-actions">
                  <select
                    v-if="consoleTab === 'samples' && samples.length > 1"
                    v-model="selectedSample"
                    aria-label="选择样例"
                  >
                    <option v-for="(item, index) in samples" :key="item.number" :value="index">
                      样例 {{ item.number }}
                    </option>
                  </select>
                  <button
                    type="button"
                    class="sample-collapse-btn"
                    :aria-label="samplesCollapsed ? '展开面板' : '收起面板'"
                    :aria-expanded="!samplesCollapsed"
                    @click="samplesCollapsed = !samplesCollapsed"
                  >
                    <ChevronDown v-if="samplesCollapsed" :size="15" aria-hidden="true" />
                    <ChevronUp v-else :size="15" aria-hidden="true" />
                  </button>
                </div>
              </div>

              <!-- Tab 1: Parsed Samples -->
              <div v-show="!samplesCollapsed && consoleTab === 'samples'" class="sample-panes">
                <section class="sample-pane" aria-labelledby="example-input-heading">
                  <div class="sample-pane-heading">
                    <h4 id="example-input-heading">输入</h4>
                    <div class="sample-pane-btns">
                      <button
                        v-if="sample?.input !== undefined"
                        class="sample-copy"
                        type="button"
                        @click="fillScratchFromSample(selectedSample)"
                      >
                        <span>转入自测</span>
                      </button>
                      <button
                        v-if="sample?.input !== undefined"
                        class="sample-copy"
                        type="button"
                        aria-label="复制样例输入"
                        @click="copySample(sample.input)"
                      >
                        <Copy :size="12" aria-hidden="true" />
                        <span>复制</span>
                      </button>
                    </div>
                  </div>
                  <pre v-if="sample?.input !== undefined" tabindex="0">{{ sample.input }}</pre>
                  <p v-else class="sample-fallback">
                    未识别到结构化输入样例，
                    <button type="button" class="inline-text-btn" @click="focusStatement">
                      请查看题面
                    </button>
                  </p>
                </section>

                <section class="sample-pane" aria-labelledby="example-output-heading">
                  <div class="sample-pane-heading">
                    <h4 id="example-output-heading">输出</h4>
                    <button
                      v-if="sample?.output !== undefined"
                      class="sample-copy"
                      type="button"
                      aria-label="复制样例输出"
                      @click="copySample(sample.output)"
                    >
                      <Copy :size="12" aria-hidden="true" />
                      <span>复制</span>
                    </button>
                  </div>
                  <pre v-if="sample?.output !== undefined" tabindex="0">{{ sample.output }}</pre>
                  <p v-else class="sample-fallback">
                    未识别到结构化输出样例，
                    <button type="button" class="inline-text-btn" @click="focusStatement">
                      请查看题面
                    </button>
                  </p>
                </section>
              </div>

              <!-- Tab 2: Custom Scratchpad -->
              <div v-show="!samplesCollapsed && consoleTab === 'scratch'" class="sample-panes">
                <section class="sample-pane">
                  <div class="sample-pane-heading">
                    <h4>自定义输入 (stdin)</h4>
                    <button
                      v-if="customInput"
                      class="sample-copy"
                      type="button"
                      @click="copySample(customInput, '已复制自定义输入')"
                    >
                      <Copy :size="12" aria-hidden="true" />
                      <span>复制输入</span>
                    </button>
                  </div>
                  <textarea
                    v-model="customInput"
                    class="scratch-textarea"
                    aria-label="自定义标准输入"
                    placeholder="在此粘贴或构造边界测试输入…"
                  ></textarea>
                </section>
                <section class="sample-pane">
                  <div class="sample-pane-heading">
                    <h4>预期输出对照</h4>
                    <button
                      v-if="customExpected"
                      class="sample-copy"
                      type="button"
                      @click="copySample(customExpected, '已复制预期输出')"
                    >
                      <Copy :size="12" aria-hidden="true" />
                      <span>复制预期</span>
                    </button>
                  </div>
                  <textarea
                    v-model="customExpected"
                    class="scratch-textarea"
                    aria-label="自定义预期输出"
                    placeholder="在此记录预期输出以便本地对拍…"
                  ></textarea>
                </section>
              </div>

              <!-- Tab 3: Recent Submissions -->
              <div v-show="!samplesCollapsed && consoleTab === 'history'" class="history-pane">
                <p v-if="loadingHistory" class="history-empty">正在读取本题提交记录…</p>
                <p v-else-if="!recentSubmissions.length" class="history-empty">
                  本题暂无提交记录，完成编码后按 Ctrl/⌘ + Enter 提交评测。
                </p>
                <div v-else class="history-list">
                  <RouterLink
                    v-for="item in recentSubmissions"
                    :key="item.submitId"
                    :to="`/submissions/${item.submitId}`"
                    class="history-row"
                  >
                    <JudgeStatusBadge :status="item.status" />
                    <span class="history-lang">{{ languages[item.language].label }}</span>
                    <span
                      v-if="item.judgeInfo?.time !== null && item.judgeInfo?.time !== undefined"
                      class="history-metric"
                    >
                      {{ item.judgeInfo.time }} ms
                    </span>
                    <span class="history-time">{{ formatShanghaiDateTime(item.createdAt) }}</span>
                  </RouterLink>
                </div>
              </div>
            </section>
          </section>
        </template>
      </NSplit>

      <section
        v-else-if="desktopMode === 'statement'"
        class="statement-pane single-pane"
        aria-labelledby="statement-heading"
        tabindex="0"
      >
        <div class="statement-header-meta">
          <span class="record-id">#{{ question.questionId }}</span>
          <span v-if="parsedTitle.code" class="source-pill">{{ parsedTitle.code }}</span>
          <span v-if="difficultyLabel" class="difficulty-chip" :class="difficultyLabel.cls">
            {{ difficultyLabel.text }}
          </span>
        </div>
        <h1 id="statement-heading">{{ parsedTitle.name }}</h1>
        <div class="problem-limits">
          <span class="limit-pill">
            <Clock :size="13" aria-hidden="true" />
            时间限制 {{ formatTimeLimit(question.timeLimitMs) }}
          </span>
          <span class="limit-pill">
            <Cpu :size="13" aria-hidden="true" />
            内存限制 {{ formatMemoryLimit(question.memoryLimitKiB) }}
          </span>
        </div>
        <QuestionContent :source="question.content" :strip-meta="true" />
      </section>

      <section v-else class="source-pane single-pane" aria-labelledby="source-heading">
        <div class="source-toolbar">
          <div class="source-heading-group">
            <Code2 :size="16" aria-hidden="true" />
            <h2 id="source-heading">代码 · {{ parsedTitle.name }}</h2>
          </div>
          <div class="source-actions">
            <select
              v-model="language"
              aria-label="编程语言"
              :disabled="busy || loadingLanguages || !directory.length"
            >
              <option v-if="!language" :value="undefined" disabled>选择编程语言</option>
              <option v-if="language && !enabledLanguage" :value="language" disabled>
                {{ languages[language].label }}（不可用）
              </option>
              <option v-for="item in directory" :key="item.code" :value="item.code">
                {{ item.displayName }} · {{ item.toolchainVersion }}
              </option>
            </select>
            <NButton size="small" secondary :disabled="busy || !language" @click="resetTemplate">
              <template #icon>
                <RotateCcw :size="13" aria-hidden="true" />
              </template>
              重置
            </NButton>
            <NButton
              class="submit-button"
              type="primary"
              :disabled="!canSubmit || !enabledLanguage || loadingLanguages"
              @click="submit"
            >
              <template #icon>
                <Send :size="14" aria-hidden="true" />
              </template>
              {{ busy ? '提交中…' : retry ? '重试本次提交' : '提交代码' }}
            </NButton>
          </div>
        </div>
        <div class="source-body">
          <p v-if="loadingLanguages" class="editor-notice" role="status">正在加载可用语言…</p>
          <p v-else-if="!directory.length" class="editor-notice" role="status">
            {{ languageError || '当前没有可用的编程语言' }}
            <NButton size="small" @click="loadLanguages">重新加载</NButton>
          </p>
          <SourceEditor
            v-if="language"
            ref="sourceEditorRef"
            :key="language"
            v-model="code"
            :question-id="questionId"
            :language="language"
            :font-size="editorFontSize"
          />
        </div>
        <div class="source-footer">
          <span v-if="language" class="entry-file-badge">
            <FileCode2 :size="13" aria-hidden="true" />
            入口文件 <code>{{ languages[language].file }}</code>
          </span>
          <span v-if="hasSavedDraft" class="draft-saved-badge">本地草稿已保存</span>
          <span :class="{ 'bytes-over': bytes > 65536 }">{{ bytes }} / 65,536 字节</span>
        </div>
        <div v-if="error || traceId || acceptedId" class="submission-feedback">
          <p v-if="error" role="alert">{{ error }}</p>
          <RequestReference v-if="traceId" :trace-id="traceId" />
          <RouterLink v-if="acceptedId" :to="'/submissions/' + acceptedId">
            查看已受理的提交
          </RouterLink>
        </div>
      </section>
    </div>

    <!-- Mobile Workbench -->
    <div v-else class="mobile-workbench">
      <header class="mobile-problem-header">
        <div class="statement-header-meta">
          <span class="record-id">#{{ question.questionId }}</span>
          <span v-if="parsedTitle.code" class="source-pill">{{ parsedTitle.code }}</span>
          <span v-if="difficultyLabel" class="difficulty-chip" :class="difficultyLabel.cls">
            {{ difficultyLabel.text }}
          </span>
        </div>
        <h1 id="statement-heading">{{ parsedTitle.name }}</h1>
        <div class="problem-limits">
          <span class="limit-pill">
            <Clock :size="12" aria-hidden="true" />
            时间限制 {{ formatTimeLimit(question.timeLimitMs) }}
          </span>
          <span class="limit-pill">
            <Cpu :size="12" aria-hidden="true" />
            内存限制 {{ formatMemoryLimit(question.memoryLimitKiB) }}
          </span>
        </div>
      </header>

      <div class="mobile-workbench-tabs" role="tablist" aria-label="解题视图切换">
        <button
          type="button"
          role="tab"
          :aria-selected="mobileTab === 'statement'"
          class="mobile-tab-btn"
          :class="{ 'is-active': mobileTab === 'statement' }"
          @click="mobileTab = 'statement'"
        >
          <BookOpen :size="15" aria-hidden="true" />
          <span>题面</span>
        </button>
        <button
          type="button"
          role="tab"
          :aria-selected="mobileTab === 'code'"
          class="mobile-tab-btn"
          :class="{ 'is-active': mobileTab === 'code' }"
          @click="mobileTab = 'code'"
        >
          <Code2 :size="15" aria-hidden="true" />
          <span>编码</span>
        </button>
        <button
          type="button"
          role="tab"
          :aria-selected="mobileTab === 'samples'"
          class="mobile-tab-btn"
          :class="{ 'is-active': mobileTab === 'samples' }"
          @click="mobileTab = 'samples'"
        >
          <FlaskConical :size="15" aria-hidden="true" />
          <span>样例 ({{ samples.length }})</span>
        </button>
      </div>

      <section
        v-show="mobileTab === 'statement'"
        class="statement-pane mobile-pane"
        aria-labelledby="statement-heading"
      >
        <QuestionContent :source="question.content" :strip-meta="true" />
        <div class="mobile-cta-bar">
          <NButton type="primary" size="large" block @click="mobileTab = 'code'">
            <template #icon>
              <Code2 :size="16" aria-hidden="true" />
            </template>
            前往编写代码
          </NButton>
        </div>
      </section>

      <section
        v-show="mobileTab === 'code'"
        class="source-pane mobile-pane"
        aria-labelledby="source-heading"
      >
        <div class="source-toolbar">
          <h2 id="source-heading" class="sr-only">代码</h2>
          <select
            v-model="language"
            aria-label="编程语言"
            style="flex: 1 1 auto"
            :disabled="busy || loadingLanguages || !directory.length"
          >
            <option v-if="!language" :value="undefined" disabled>选择编程语言</option>
            <option v-if="language && !enabledLanguage" :value="language" disabled>
              {{ languages[language].label }}（不可用）
            </option>
            <option v-for="item in directory" :key="item.code" :value="item.code">
              {{ item.displayName }} · {{ item.toolchainVersion }}
            </option>
          </select>
          <NButton size="small" secondary :disabled="busy || !language" @click="resetTemplate">
            <template #icon>
              <RotateCcw :size="13" aria-hidden="true" />
            </template>
            重置
          </NButton>
        </div>

        <div class="source-body mobile-source-body">
          <p v-if="loadingLanguages" class="editor-notice" role="status">正在加载可用语言…</p>
          <p v-else-if="!directory.length" class="editor-notice" role="status">
            {{ languageError || '当前没有可用的编程语言' }}
            <NButton size="small" @click="loadLanguages">重新加载</NButton>
          </p>
          <SourceEditor
            v-if="language"
            ref="sourceEditorRef"
            :key="language"
            v-model="code"
            :question-id="questionId"
            :language="language"
            :font-size="editorFontSize"
          />
        </div>

        <div class="mobile-symbol-bar" aria-label="快捷符号">
          <button
            v-for="sym in quickSymbols"
            :key="sym.label"
            type="button"
            class="symbol-key"
            @click="insertQuickSymbol(sym.value)"
          >
            {{ sym.label }}
          </button>
        </div>

        <div class="source-footer">
          <span v-if="language" class="entry-file-badge">
            <code>{{ languages[language].file }}</code>
          </span>
          <span v-if="hasSavedDraft" class="draft-saved-badge">草稿已存</span>
          <span :class="{ 'bytes-over': bytes > 65536 }">{{ bytes }} / 65,536 字节</span>
        </div>

        <div v-if="error || traceId || acceptedId" class="submission-feedback">
          <p v-if="error" role="alert">{{ error }}</p>
          <RequestReference v-if="traceId" :trace-id="traceId" />
          <RouterLink v-if="acceptedId" :to="'/submissions/' + acceptedId">
            查看已受理的提交
          </RouterLink>
        </div>

        <div class="mobile-submit-bar">
          <NButton
            class="submit-button"
            type="primary"
            size="large"
            block
            :disabled="!canSubmit || !enabledLanguage || loadingLanguages"
            @click="submit"
          >
            <template #icon>
              <Send :size="16" aria-hidden="true" />
            </template>
            {{ busy ? '提交中…' : retry ? '重试本次提交' : '提交代码' }}
          </NButton>
        </div>
      </section>

      <section
        v-show="mobileTab === 'samples'"
        class="sample-panel mobile-sample-panel"
        aria-label="样例输入输出"
      >
        <div class="sample-toolbar">
          <h3>样例</h3>
          <select v-if="samples.length > 1" v-model="selectedSample" aria-label="选择样例">
            <option v-for="(item, index) in samples" :key="item.number" :value="index">
              样例 {{ item.number }}
            </option>
          </select>
        </div>
        <div class="sample-panes mobile-sample-panes">
          <section class="sample-pane" aria-labelledby="example-input-heading">
            <div class="sample-pane-heading">
              <h4 id="example-input-heading">输入</h4>
              <button
                v-if="sample?.input !== undefined"
                class="sample-copy"
                type="button"
                aria-label="复制样例输入"
                @click="copySample(sample.input)"
              >
                <Copy :size="12" aria-hidden="true" />
                <span>复制</span>
              </button>
            </div>
            <pre v-if="sample?.input !== undefined" tabindex="0">{{ sample.input }}</pre>
            <p v-else>未识别到结构化输入样例，请查看题面</p>
          </section>
          <section class="sample-pane" aria-labelledby="example-output-heading">
            <div class="sample-pane-heading">
              <h4 id="example-output-heading">输出</h4>
              <button
                v-if="sample?.output !== undefined"
                class="sample-copy"
                type="button"
                aria-label="复制样例输出"
                @click="copySample(sample.output)"
              >
                <Copy :size="12" aria-hidden="true" />
                <span>复制</span>
              </button>
            </div>
            <pre v-if="sample?.output !== undefined" tabindex="0">{{ sample.output }}</pre>
            <p v-else>未识别到结构化输出样例，请查看题面</p>
          </section>
        </div>
      </section>
    </div>
  </template>

  <div v-else class="mobile-card" style="padding: 24px">
    <NSkeleton text style="width: 40%; height: 28px" />
    <NSkeleton text style="width: 100%; margin-top: 12px" :repeat="6" />
    <span class="sr-only" role="status">正在加载题目…</span>
  </div>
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

.workbench-topbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-bottom: var(--oj-space-3);
}

.workbench-topbar-left,
.workbench-topbar-right {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.workbench-back {
  margin-bottom: 0;
}

.problem-stepper {
  display: inline-flex;
  align-items: center;
  border: 1px solid var(--oj-glass-edge);
  border-radius: 999px;
  background: var(--oj-glass);
  padding: 2px;
  box-shadow: 0 2px 6px rgb(54 94 146 / 6%);
}

.stepper-btn {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 4px 10px;
  border-radius: 999px;
  color: var(--oj-ink);
  font-size: 12px;
  font-weight: 600;
  text-decoration: none;
  transition:
    background-color 120ms ease,
    color 120ms ease;
}

.stepper-btn:not(.is-disabled):hover {
  background: var(--oj-subtle);
  color: var(--oj-link);
}

.stepper-btn.is-disabled {
  color: var(--oj-muted);
  opacity: 0.45;
  cursor: not-allowed;
}

.stepper-pos {
  padding-inline: 8px;
  border-inline: 1px solid var(--oj-border);
  color: var(--oj-muted);
  font: 600 11.5px/1 var(--oj-code-font);
  font-variant-numeric: tabular-nums;
}

.topbar-history-link {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 5px 12px;
  border: 1px solid var(--oj-border);
  border-radius: 999px;
  background: var(--oj-surface);
  color: var(--oj-muted);
  font-size: 12px;
  font-weight: 600;
  text-decoration: none;
}

.topbar-history-link:hover {
  border-color: var(--oj-link);
  color: var(--oj-link);
}

.workbench-mode-switch {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 3px;
  border: 1px solid var(--oj-border);
  border-radius: 999px;
  background: var(--oj-glass);
}

.mode-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 5px 12px;
  border: 0;
  border-radius: 999px;
  background: transparent;
  color: var(--oj-muted);
  font: inherit;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
}

.mode-btn.is-active {
  background: var(--oj-surface);
  color: var(--oj-link);
  box-shadow: 0 1px 4px rgb(27 42 67 / 10%);
}

.workbench-split {
  height: max(39rem, calc(100dvh - 9.5rem));
}

.workbench-split :deep(.n-split-pane-1),
.workbench-split :deep(.n-split-pane-2) {
  display: flex;
  min-width: 0;
  min-height: 0;
}

.split-handle {
  display: grid;
  place-items: center;
  width: 100%;
  height: 100%;
  cursor: col-resize;
}

.split-handle-grip {
  width: 4px;
  height: 44px;
  border-radius: 999px;
  background: var(--oj-border);
  transition: background-color 140ms ease;
}

.split-handle:hover .split-handle-grip {
  background: var(--oj-link);
}

.statement-pane,
.source-pane {
  flex: 1 1 auto;
  min-width: 0;
  min-height: 0;
  background: var(--oj-glass);
  border: 1px solid var(--oj-glass-edge);
  border-radius: 14px;
  box-shadow: var(--oj-glass-shadow);
  backdrop-filter: blur(16px);
}

.single-pane {
  min-height: max(36rem, calc(100dvh - 10rem));
}

.statement-pane {
  overflow: auto;
  padding: clamp(1rem, 2vw, 1.5rem);
}

.statement-header-meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin-bottom: 6px;
  color: var(--oj-muted);
}

.source-pill {
  padding: 2px 8px;
  border: 1px solid var(--oj-border);
  border-radius: 6px;
  background: var(--oj-subtle);
  color: var(--oj-link);
  font: 600 12px/1.3 var(--oj-code-font);
}

.difficulty-chip {
  padding: 2px 9px;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 700;
}

.difficulty-chip.is-easy {
  background: var(--oj-success-bg);
  color: var(--oj-success);
}

.difficulty-chip.is-medium {
  background: var(--oj-warning-bg);
  color: var(--oj-warning);
}

.difficulty-chip.is-hard {
  background: var(--oj-error-background);
  color: var(--oj-error);
}

.original-problem-link {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  margin-inline-start: auto;
  font-size: 12px;
  font-weight: 600;
  text-decoration: none;
}

.original-problem-link:hover {
  text-decoration: underline;
}

.statement-pane h1,
.mobile-problem-header h1 {
  margin-bottom: var(--oj-space-2);
}

.problem-limits {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin: 0 0 var(--oj-space-4);
  padding-bottom: var(--oj-space-3);
  border-bottom: 1px solid var(--oj-border);
}

.limit-pill {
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
  font-variant-numeric: tabular-nums;
}

.source-pane {
  display: flex;
  flex-direction: column;
  overflow: auto;
}

.source-heading-group {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.source-toolbar,
.source-actions,
.source-footer,
.sample-toolbar,
.sample-toolbar-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--oj-space-2);
}

.source-toolbar,
.source-footer,
.sample-toolbar {
  justify-content: space-between;
  padding: var(--oj-space-2) var(--oj-space-3);
  background: var(--oj-subtle);
}

.source-toolbar {
  border-bottom: 1px solid var(--oj-border);
}

.source-toolbar h2,
.sample-toolbar h3,
.sample-pane h4 {
  margin: 0;
  font-size: 14px;
}

.source-toolbar select,
.sample-toolbar select {
  max-width: 100%;
  padding: 5px 10px;
  border: 1px solid var(--oj-border);
  border-radius: 8px;
  background: var(--oj-surface);
  color: var(--oj-ink);
  font: inherit;
  font-size: 13px;
}

.font-size-group {
  display: inline-flex;
  align-items: center;
  border: 1px solid var(--oj-border);
  border-radius: 8px;
  background: var(--oj-surface);
  overflow: hidden;
}

.font-btn {
  display: grid;
  place-items: center;
  width: 26px;
  height: 28px;
  border: 0;
  background: transparent;
  color: var(--oj-muted);
  cursor: pointer;
}

.font-btn:hover:not(:disabled) {
  background: var(--oj-hover);
  color: var(--oj-link);
}

.font-btn:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}

.font-size-val {
  padding-inline: 5px;
  color: var(--oj-muted);
  font: 600 11px/1 var(--oj-code-font);
  font-variant-numeric: tabular-nums;
}

.submit-kbd {
  margin-inline-start: 6px;
  padding: 1px 5px;
  border-radius: 4px;
  background: rgb(255 255 255 / 20%);
  font: 600 11px/1.2 var(--oj-code-font);
}

.source-body {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-height: 15rem;
}

.source-body :deep(.code-editor),
.source-body :deep(textarea) {
  flex: 1;
  min-height: 0;
  height: auto;
  border: 0;
}

.source-body :deep(textarea) {
  padding: var(--oj-space-3);
  resize: none;
  background: var(--oj-surface);
  color: var(--oj-ink);
}

.source-body :deep(p),
.submission-feedback {
  padding-inline: var(--oj-space-3);
}

.source-footer {
  color: var(--oj-muted);
  font-size: 12px;
  border-top: 1px solid var(--oj-border);
}

.entry-file-badge {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}

.draft-saved-badge {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  color: var(--oj-success);
  font-weight: 600;
}

.source-footer > :last-child {
  margin-inline-start: auto;
  font-variant-numeric: tabular-nums;
}

.bytes-over {
  color: var(--oj-error);
  font-weight: 700;
}

/* Console / Sample Panel */
.sample-panel {
  display: flex;
  flex: 0 0 clamp(11rem, 29%, 16rem);
  flex-direction: column;
  min-height: 0;
  margin: 8px;
  overflow: hidden;
  background: var(--oj-glass);
  border: 1px solid var(--oj-glass-edge);
  border-radius: 10px;
  box-shadow: var(--oj-glass-shadow);
}

.sample-panel.is-collapsed {
  flex: 0 0 auto;
}

.console-tabs {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.console-tab-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 4px 10px;
  border: 1px solid transparent;
  border-radius: 7px;
  background: transparent;
  color: var(--oj-muted);
  font: inherit;
  font-size: 12.5px;
  font-weight: 650;
  cursor: pointer;
}

.console-tab-btn:hover {
  color: var(--oj-ink);
}

.console-tab-btn.is-active {
  border-color: var(--oj-border);
  background: var(--oj-surface);
  color: var(--oj-link);
}

.sample-collapse-btn {
  display: inline-grid;
  place-items: center;
  width: 28px;
  height: 28px;
  border: 1px solid var(--oj-border);
  border-radius: 6px;
  background: var(--oj-surface);
  color: var(--oj-muted);
  cursor: pointer;
}

.sample-panes {
  display: grid;
  flex: 1;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  min-height: 0;
  border-top: 1px solid var(--oj-border);
}

.sample-pane {
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  padding: var(--oj-space-2) var(--oj-space-3);
}

.sample-pane + .sample-pane {
  border-inline-start: 1px solid var(--oj-border);
}

.sample-pane pre,
.scratch-textarea {
  flex: 1;
  min-height: 0;
  margin: var(--oj-space-2) 0 0;
  overflow: auto;
  padding: 8px 10px;
  border: 1px solid var(--oj-border);
  border-radius: 6px;
  background: var(--oj-code-surface);
  color: var(--oj-ink);
  font: 13px/1.55 var(--oj-code-font);
}

.scratch-textarea {
  width: 100%;
  resize: none;
}

.sample-pane p {
  color: var(--oj-muted);
  font-size: 13px;
}

.inline-text-btn {
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--oj-link);
  font: inherit;
  font-weight: 650;
  cursor: pointer;
  text-decoration: underline;
}

.sample-pane-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}

.sample-pane-btns {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}

.history-pane {
  flex: 1;
  overflow: auto;
  padding: 10px 12px;
  border-top: 1px solid var(--oj-border);
}

.history-empty {
  margin: 12px 0;
  color: var(--oj-muted);
  font-size: 13px;
  text-align: center;
}

.history-list {
  display: grid;
  gap: 6px;
}

.history-row {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 6px 10px;
  border: 1px solid var(--oj-border);
  border-radius: 8px;
  background: var(--oj-surface);
  color: var(--oj-ink);
  font-size: 12.5px;
  text-decoration: none;
}

.history-row:hover {
  border-color: var(--oj-link);
}

.history-lang {
  font-weight: 600;
}

.history-metric {
  color: var(--oj-muted);
  font-family: var(--oj-code-font);
}

.history-time {
  margin-inline-start: auto;
  color: var(--oj-muted);
  font-size: 12px;
}

.submit-button:not(:disabled) {
  color: #fff;
  background: var(--oj-accent-gradient);
  box-shadow: 0 3px 9px var(--oj-control-glow);
}

.submit-button:not(:disabled):hover {
  color: #fff;
  box-shadow: 0 6px 14px var(--oj-control-glow);
}

/* Mobile Workbench */
.mobile-workbench {
  display: grid;
  gap: 12px;
}

.mobile-problem-header {
  padding: 14px;
  border: 1px solid var(--oj-glass-edge);
  border-radius: 14px;
  background: var(--oj-glass);
  box-shadow: var(--oj-glass-shadow);
}

.mobile-problem-header h1 {
  font-size: 19px;
  line-height: 1.3;
}

.mobile-problem-header .problem-limits {
  margin: 0;
  padding: 0;
  border: 0;
}

.mobile-workbench-tabs {
  position: sticky;
  top: 56px;
  z-index: 20;
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 4px;
  padding: 4px;
  border: 1px solid var(--oj-border);
  border-radius: 12px;
  background: var(--oj-glass-strong);
  backdrop-filter: blur(14px);
}

.mobile-tab-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  min-height: 38px;
  padding: 6px 8px;
  border: 0;
  border-radius: 9px;
  background: transparent;
  color: var(--oj-muted);
  font: inherit;
  font-size: 13px;
  font-weight: 650;
  cursor: pointer;
}

.mobile-tab-btn.is-active {
  background: var(--oj-accent-gradient);
  color: #fff;
  box-shadow: 0 2px 8px var(--oj-control-glow);
}

.mobile-pane {
  overflow: visible;
}

.mobile-source-body {
  min-height: clamp(18rem, 48dvh, 30rem);
}

.mobile-symbol-bar {
  display: flex;
  gap: 6px;
  overflow-x: auto;
  padding: 8px 10px;
  border-top: 1px solid var(--oj-border);
  background: var(--oj-subtle);
  scrollbar-width: none;
}

.mobile-symbol-bar::-webkit-scrollbar {
  display: none;
}

.symbol-key {
  flex: none;
  min-width: 38px;
  height: 34px;
  padding: 0 10px;
  border: 1px solid var(--oj-border);
  border-radius: 7px;
  background: var(--oj-surface);
  color: var(--oj-ink);
  font: 600 13px var(--oj-code-font);
  cursor: pointer;
}

.symbol-key:active {
  border-color: var(--oj-link);
  background: var(--oj-hover);
}

.mobile-cta-bar,
.mobile-submit-bar {
  padding: 12px;
  border-top: 1px solid var(--oj-border);
  background: var(--oj-subtle);
}

.mobile-cta-bar {
  margin: 16px -1rem -1rem;
  border-radius: 0 0 14px 14px;
}

.mobile-sample-panel {
  flex: none;
  margin: 0;
}

.mobile-sample-panes {
  grid-template-columns: minmax(0, 1fr);
}

.mobile-sample-panes .sample-pane + .sample-pane {
  border-inline-start: 0;
  border-top: 1px solid var(--oj-border);
}

.mobile-sample-panes .sample-pane pre {
  min-height: 5rem;
  max-height: 14rem;
}
</style>
