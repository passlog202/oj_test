<script setup lang="ts">
import { Code2, Cpu, Sparkles } from '@lucide/vue'
</script>

<template>
  <div class="auth-layout">
    <div class="auth-intro">
      <span class="auth-mark" aria-hidden="true">&lt;/&gt;</span>
      <p class="auth-title">从读题到提交</p>
      <p>练习算法，在线编写代码，实时查看判题结果。</p>
      <div class="auth-highlights" aria-hidden="true">
        <span class="auth-highlight-pill"><Code2 :size="13" /> 多语言在线编辑</span>
        <span class="auth-highlight-pill"><Sparkles :size="13" /> 公式精准排版</span>
        <span class="auth-highlight-pill"><Cpu :size="13" /> 实时判题追踪</span>
      </div>
    </div>
    <slot />
  </div>
</template>
