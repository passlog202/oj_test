<script setup lang="ts">
import { NButton } from 'naive-ui'
import { ShieldAlert } from '@lucide/vue'
</script>

<template>
  <div class="page-state-shell">
    <section class="page-state">
      <div class="page-state-icon">
        <ShieldAlert :size="28" aria-hidden="true" />
      </div>
      <h1>没有管理权限</h1>
      <p>当前账号不具备管理员权限，无法访问此页面。</p>
      <RouterLink v-slot="{ href, navigate }" to="/questions" custom>
        <NButton tag="a" :href="href" type="primary" @click="navigate">返回题库</NButton>
      </RouterLink>
    </section>
  </div>
</template>
