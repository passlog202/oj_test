<script setup lang="ts">
import { NButton } from 'naive-ui'
import { Compass } from '@lucide/vue'
</script>

<template>
  <div class="page-state-shell">
    <section class="page-state">
      <div class="page-state-icon">
        <Compass :size="28" aria-hidden="true" />
      </div>
      <h1>页面不存在</h1>
      <p>访问的地址无效或已被移除，请返回题库继续浏览。</p>
      <RouterLink v-slot="{ href, navigate }" to="/questions" custom>
        <NButton tag="a" :href="href" type="primary" @click="navigate">返回题库</NButton>
      </RouterLink>
    </section>
  </div>
</template>
