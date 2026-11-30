<script setup lang="ts">
import { onBeforeUnmount, reactive, ref } from 'vue'
import { NButton, NInput } from 'naive-ui'
import { useRouter } from 'vue-router'
import { contestError, createContest } from '../../api/contests'

const router = useRouter()
const request = new AbortController()
const fields = reactive({
  title: '',
  description: '',
  start: '',
  freeze: '',
  end: '',
  unfreeze: '',
  questions: '',
})
const busy = ref(false)
const error = ref('')
onBeforeUnmount(() => request.abort())

function timestamp(value: string) {
  return value ? new Date(value).toISOString() : null
}

async function create() {
  busy.value = true
  error.value = ''
  try {
    const startTime = timestamp(fields.start)
    const endTime = timestamp(fields.end)
    if (!startTime || !endTime) return
    const contest = await createContest(
      {
        title: fields.title,
        description: fields.description,
        startTime,
        endTime,
        freezeTime: timestamp(fields.freeze),
        unfreezeTime: timestamp(fields.unfreeze),
        questionIds: fields.questions.trim().split(/[\s,，]+/),
      },
      request.signal,
    )
    if (!request.signal.aborted) await router.push('/contests/' + contest.id)
  } catch (cause) {
    if (!request.signal.aborted) error.value = contestError(cause)
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <section>
    <RouterLink to="/contests">返回竞赛</RouterLink>
    <h1>创建竞赛</h1>
    <form class="contest-form" @submit.prevent="create">
      <label>
        <span>竞赛名称</span>
        <NInput v-model:value="fields.title" :input-props="{ required: true }" />
      </label>
      <label>
        <span>说明（可选）</span>
        <NInput v-model:value="fields.description" type="textarea" />
      </label>
      <fieldset>
        <legend>赛程（本地时区）</legend>
        <label
          >开始时间 <input v-model="fields.start" type="datetime-local" step="1" required
        /></label>
        <label
          >结束时间 <input v-model="fields.end" type="datetime-local" step="1" required
        /></label>
        <label
          >封榜时间（可选） <input v-model="fields.freeze" type="datetime-local" step="1"
        /></label>
        <label
          >自动解榜时间（可选） <input v-model="fields.unfreeze" type="datetime-local" step="1"
        /></label>
      </fieldset>
      <label>
        <span>题目 ID</span>
        <NInput
          v-model:value="fields.questions"
          placeholder="按出题顺序输入，用逗号或空格分隔"
          :input-props="{ required: true }"
        />
      </label>
      <p v-if="error" role="alert">{{ error }}</p>
      <div class="filter-actions">
        <NButton type="primary" attr-type="submit" :loading="busy">保存草稿</NButton>
      </div>
    </form>
  </section>
</template>

<style scoped>
h1 {
  margin-top: 14px;
}
.contest-form,
fieldset {
  display: grid;
  gap: 16px;
}
.contest-form {
  max-width: 650px;
}
fieldset {
  border: 1px solid var(--oj-border);
  border-radius: 8px;
  grid-template-columns: repeat(auto-fit, minmax(min(190px, 100%), 1fr));
}
label {
  display: grid;
  gap: 6px;
}
input {
  border: 1px solid var(--oj-border);
  border-radius: 8px;
  padding: 8px;
  background: var(--oj-surface);
  color: var(--oj-ink);
}
</style>
