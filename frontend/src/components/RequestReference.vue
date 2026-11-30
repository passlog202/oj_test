<script setup lang="ts">
import { ref, watch } from 'vue'
import { NButton } from 'naive-ui'

const props = defineProps<{ traceId: string }>()
const feedback = ref('')
watch(
  () => props.traceId,
  () => {
    feedback.value = ''
  },
)

async function copy() {
  try {
    await navigator.clipboard.writeText(props.traceId)
    feedback.value = '已复制'
  } catch {
    feedback.value = '请选中编号手动复制'
  }
}
</script>

<template>
  <p>
    请求编号 <code>{{ traceId }}</code>
    <NButton size="tiny" @click="copy">复制编号</NButton>
    <span role="status">{{ feedback }}</span>
  </p>
</template>
