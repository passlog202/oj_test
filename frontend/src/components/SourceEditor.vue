<script setup lang="ts">
import { onBeforeUnmount, onErrorCaptured, ref, shallowRef, type Component } from 'vue'
import { reportError } from '../utils/diagnostics'
import { languages, type LanguageCode } from '../utils/languages'

const props = withDefaults(
  defineProps<{
    questionId: string
    language: LanguageCode
    fontSize?: number
  }>(),
  {
    fontSize: 14,
  },
)
const source = defineModel<string>({ required: true })
const editor = shallowRef<Component>()
const editorRef = ref<{ insertSnippet?: (snippet: string) => void }>()
const textareaRef = ref<HTMLTextAreaElement>()
const failed = ref(false)
const loading = ref(false)
const enhanceButton = ref<HTMLButtonElement>()
const initialSelection = shallowRef<{ start: number; end: number; focus: boolean }>()
let active = true

function usePlainEditor(cause: unknown) {
  if (!active) return
  reportError('resource-error', cause)
  editor.value = undefined
  failed.value = true
}

function insertSnippet(snippet: string) {
  if (editorRef.value?.insertSnippet) {
    editorRef.value.insertSnippet(snippet)
    return
  }
  const textarea = textareaRef.value
  if (!textarea) {
    source.value += snippet
    return
  }
  const start = textarea.selectionStart ?? source.value.length
  const end = textarea.selectionEnd ?? start
  source.value = source.value.slice(0, start) + snippet + source.value.slice(end)
  requestAnimationFrame(() => {
    textarea.focus()
    const pos = start + snippet.length
    textarea.setSelectionRange(pos, pos)
  })
}

defineExpose({ insertSnippet })

onErrorCaptured((cause) => {
  usePlainEditor(cause)
  return false
})

async function loadEditor() {
  if (loading.value || failed.value) return
  loading.value = true
  try {
    const module = await import('./CodeEditor.vue')
    if (!active) return
    const textarea = textareaRef.value
    if (textarea) {
      initialSelection.value = {
        start: textarea.selectionStart,
        end: textarea.selectionEnd,
        focus:
          document.activeElement === textarea || document.activeElement === enhanceButton.value,
      }
    }
    editor.value = module.default
  } catch (cause) {
    usePlainEditor(cause)
  } finally {
    loading.value = false
  }
}

onBeforeUnmount(() => {
  active = false
})
</script>

<template>
  <p v-if="failed" role="status">代码编辑器未能加载，仍可使用文本框提交。</p>
  <button
    v-if="!editor && !failed"
    ref="enhanceButton"
    class="enhance-editor"
    type="button"
    :aria-disabled="loading"
    @click="loadEditor"
  >
    {{ loading ? '正在加载编辑器…' : '启用增强编辑器' }}
  </button>
  <component
    :is="editor"
    v-if="editor"
    ref="editorRef"
    v-model="source"
    :question-id="props.questionId"
    :language="props.language"
    :font-size="props.fontSize"
    :initial-selection="initialSelection"
    @worker-error="usePlainEditor"
  />
  <textarea
    v-else
    ref="textareaRef"
    v-model="source"
    :aria-label="`${languages[props.language].label} 源码`"
    :style="{ fontSize: `${props.fontSize}px` }"
    rows="16"
  ></textarea>
</template>

<style scoped>
.enhance-editor {
  color: inherit;
  font: inherit;
  margin-bottom: 0.5rem;
}

textarea {
  width: 100%;
  min-height: 24rem;
  font: inherit;
  font-family: var(--oj-code-font);
  line-height: 1.55;
}
</style>
