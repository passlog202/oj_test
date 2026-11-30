<script setup lang="ts">
import { onBeforeUnmount, onErrorCaptured, onMounted, ref, shallowRef, type Component } from 'vue'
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

onMounted(() => {
  void import('./CodeEditor.vue')
    .then((module) => {
      if (active) editor.value = module.default
    })
    .catch(usePlainEditor)
})

onBeforeUnmount(() => {
  active = false
})
</script>

<template>
  <p v-if="failed" role="status">代码编辑器未能加载，仍可使用文本框提交。</p>
  <component
    :is="editor"
    v-if="editor"
    ref="editorRef"
    v-model="source"
    :question-id="props.questionId"
    :language="props.language"
    :font-size="props.fontSize"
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
textarea {
  width: 100%;
  min-height: 24rem;
  font: inherit;
  font-family: var(--oj-code-font);
  line-height: 1.55;
}
</style>
