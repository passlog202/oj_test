<script setup lang="ts">
import { nextTick, onErrorCaptured, ref } from 'vue'
import { NButton } from 'naive-ui'
import { AlertTriangle } from '@lucide/vue'
import { reportError } from '../utils/diagnostics'

const broken = ref(false)
const heading = ref<HTMLElement>()
onErrorCaptured((cause) => {
  reportError('page-error', cause)
  broken.value = true
  void nextTick(() => heading.value?.focus())
  return false
})
</script>

<template>
  <div v-if="broken" class="page-state-shell">
    <section class="page-state" role="alert">
      <div class="page-state-icon">
        <AlertTriangle :size="28" aria-hidden="true" />
      </div>
      <h1 ref="heading" tabindex="-1">页面运行失败</h1>
      <p>重试会重新打开当前页面，未保存的编辑可能丢失。</p>
      <div class="filter-actions">
        <NButton type="primary" @click="broken = false">重试页面</NButton>
        <RouterLink v-slot="{ href, navigate }" to="/questions" custom>
          <NButton tag="a" :href="href" @click="navigate">返回题库</NButton>
        </RouterLink>
      </div>
    </section>
  </div>
  <slot v-else />
</template>
