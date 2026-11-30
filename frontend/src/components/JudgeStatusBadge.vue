<script setup lang="ts">
import { NTag } from 'naive-ui'
import { AlertTriangle, CheckCircle2, Clock, Loader2, XCircle } from '@lucide/vue'
import { statusLabels, type StatusName } from '../utils/status'

defineProps<{ status: StatusName }>()
</script>

<template>
  <NTag
    round
    :bordered="false"
    :type="
      status === 'ACCEPTED'
        ? 'success'
        : status === 'PENDING' || status === 'JUDGING'
          ? 'info'
          : 'error'
    "
  >
    <template #icon>
      <CheckCircle2 v-if="status === 'ACCEPTED'" :size="14" aria-hidden="true" />
      <Clock v-else-if="status === 'PENDING'" :size="14" aria-hidden="true" />
      <Loader2 v-else-if="status === 'JUDGING'" :size="14" class="spin-icon" aria-hidden="true" />
      <AlertTriangle
        v-else-if="status === 'SYSTEM_ERROR' || status === 'COMPILE_ERROR'"
        :size="14"
        aria-hidden="true"
      />
      <XCircle v-else :size="14" aria-hidden="true" />
    </template>
    {{ statusLabels[status] }}
  </NTag>
</template>

<style scoped>
.spin-icon {
  animation: oj-spin 1.2s linear infinite;
}

@keyframes oj-spin {
  to {
    transform: rotate(360deg);
  }
}
</style>
