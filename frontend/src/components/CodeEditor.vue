<script setup lang="ts">
import { onMounted, onBeforeUnmount, ref, watch } from 'vue'
import * as monaco from 'monaco-editor/esm/vs/editor/editor.api.js'
import '@fontsource-variable/jetbrains-mono'
import { useThemeMode } from '../composables/useThemeMode'
import { languages, type LanguageCode } from '../utils/languages'

const loadSyntax = {
  java: () => import('monaco-editor/esm/vs/basic-languages/java/java.contribution.js'),
  python: () => import('monaco-editor/esm/vs/basic-languages/python/python.contribution.js'),
  c: () => import('monaco-editor/esm/vs/basic-languages/cpp/cpp.contribution.js'),
  cpp: () => import('monaco-editor/esm/vs/basic-languages/cpp/cpp.contribution.js'),
  go: () => import('monaco-editor/esm/vs/basic-languages/go/go.contribution.js'),
}
import EditorWorker from 'monaco-editor/esm/vs/editor/editor.worker.js?worker'
const code = defineModel<string>({ required: true })
const props = withDefaults(
  defineProps<{
    questionId: string
    language: LanguageCode
    fontSize?: number
    initialSelection?: { start: number; end: number; focus: boolean }
  }>(),
  {
    fontSize: 14,
  },
)
const emit = defineEmits<{ workerError: [cause: unknown] }>()
const el = ref<HTMLElement>()
const { isDark } = useThemeMode()
let editor: monaco.editor.IStandaloneCodeEditor | undefined
let model: monaco.editor.ITextModel | undefined
let subscription: monaco.IDisposable | undefined
let resizeObserver: ResizeObserver | undefined
let layoutFrame: number | undefined
const workerEvents = new AbortController()

function insertSnippet(snippet: string) {
  if (!editor || !model) return
  const selection = editor.getSelection()
  if (!selection) return
  editor.executeEdits('mobile-snippet', [
    {
      range: selection,
      text: snippet,
      forceMoveMarkers: true,
    },
  ])
  editor.focus()
}

defineExpose({ insertSnippet })

watch(isDark, (dark) => {
  monaco.editor.setTheme(dark ? 'vs-dark' : 'vs')
})

watch(
  () => props.fontSize,
  (size) => {
    editor?.updateOptions({ fontSize: size })
  },
)

onMounted(async () => {
  await loadSyntax[props.language]()
  if (workerEvents.signal.aborted || !el.value) return
  const { label, file, syntax } = languages[props.language]
  globalThis.MonacoEnvironment = {
    getWorker() {
      try {
        const worker = new EditorWorker()
        worker.addEventListener('error', (event) => emit('workerError', event.error ?? event), {
          once: true,
          signal: workerEvents.signal,
        })
        return worker
      } catch (cause) {
        emit('workerError', cause)
        throw cause
      }
    },
  }
  const source = monaco.editor.createModel(
    code.value,
    syntax,
    monaco.Uri.parse(`inmemory://oj/questions/${props.questionId}/${file}`),
  )
  model = source
  editor = monaco.editor.create(el.value, {
    model,
    minimap: { enabled: false },
    fontFamily: getComputedStyle(el.value).getPropertyValue('--oj-code-font').trim(),
    fontSize: props.fontSize,
    fontLigatures: true,
    wordWrap: 'on',
    scrollBeyondLastLine: false,
    padding: { top: 10, bottom: 10 },
    scrollbar: { verticalScrollbarSize: 6, horizontalScrollbarSize: 6 },
    ariaLabel: `${label} 源码`,
    theme: isDark.value ? 'vs-dark' : 'vs',
  })
  if (props.initialSelection) {
    const start = source.getPositionAt(props.initialSelection.start)
    const end = source.getPositionAt(props.initialSelection.end)
    editor.setSelection(monaco.Range.fromPositions(start, end))
    if (props.initialSelection.focus && document.activeElement === document.body) editor.focus()
  }
  // Apply editor layout outside ResizeObserver delivery to avoid resizing the observed box in place.
  resizeObserver = new ResizeObserver(() => {
    if (layoutFrame !== undefined) return
    layoutFrame = requestAnimationFrame(() => {
      layoutFrame = undefined
      editor?.layout()
    })
  })
  resizeObserver.observe(el.value)
  // Recompute glyph widths if the web font arrives after Monaco has measured its fallback.
  void document.fonts.load(`${props.fontSize}px "JetBrains Mono Variable"`).then(
    () => {
      if (!workerEvents.signal.aborted) monaco.editor.remeasureFonts()
    },
    () => {},
  )
  subscription = source.onDidChangeContent(() => {
    code.value = source.getValue()
  })
})
watch(code, (value) => {
  if (model && value !== model.getValue()) model.setValue(value)
})
onBeforeUnmount(() => {
  workerEvents.abort()
  resizeObserver?.disconnect()
  if (layoutFrame !== undefined) cancelAnimationFrame(layoutFrame)
  subscription?.dispose()
  editor?.dispose()
  model?.dispose()
})
</script>
<template><div ref="el" class="code-editor"></div></template>

<style scoped>
.code-editor {
  height: 24rem;
  border: 1px solid var(--oj-border);
}
</style>
