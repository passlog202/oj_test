<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { NAvatar, NButton, NSkeleton } from 'naive-ui'
import { ArrowLeft, Edit3 } from '@lucide/vue'
import { getUser } from '../api/auth'
import { useSessionStore } from '../stores/session'
import { avatarUrl } from '../utils/avatarUrl'

const props = defineProps<{ userId: string }>()
const session = useSessionStore()
const profile = ref<Awaited<ReturnType<typeof getUser>>>()
const loading = ref(true)
const error = ref('')
const attempt = ref(0)
const avatar = computed(() => avatarUrl(profile.value?.userAvatar))

watch(
  [() => props.userId, attempt],
  async ([id], _, onCleanup) => {
    const controller = new AbortController()
    onCleanup(() => controller.abort())
    profile.value = undefined
    loading.value = true
    error.value = ''
    try {
      const result = await getUser(id, controller.signal)
      if (!controller.signal.aborted) profile.value = result
    } catch (cause) {
      if (!controller.signal.aborted)
        error.value = cause instanceof Error ? cause.message : '加载失败'
    } finally {
      if (!controller.signal.aborted) loading.value = false
    }
  },
  { immediate: true },
)
</script>

<template>
  <div class="public-profile-shell">
    <RouterLink class="back-link" to="/questions">
      <ArrowLeft :size="14" aria-hidden="true" />
      <span>返回题库</span>
    </RouterLink>

    <h1>用户资料</h1>

    <div v-if="loading" class="public-card" style="padding: 24px">
      <NSkeleton circle :width="72" :height="72" />
      <NSkeleton text style="width: 45%; margin-top: 12px" />
      <NSkeleton text style="width: 90%; margin-top: 8px" :repeat="2" />
      <p role="status" class="sr-only">正在加载资料…</p>
    </div>

    <p v-if="error" role="alert">{{ error }} <NButton @click="attempt++">重试</NButton></p>

    <article v-if="profile" class="public-card">
      <div class="public-cover"></div>
      <div class="public-body">
        <div class="public-identity">
          <NAvatar
            round
            :size="84"
            :src="avatar"
            :img-props="{ alt: '', referrerpolicy: 'no-referrer' }"
            class="public-avatar"
          >
            {{ Array.from(profile.userName)[0] }}
          </NAvatar>
          <div class="public-name-block">
            <h2>{{ profile.userName }}</h2>
            <span class="public-uid record-id">用户编号 {{ profile.userId }}</span>
          </div>
          <RouterLink
            v-if="session.user?.userId === profile.userId"
            v-slot="{ href, navigate }"
            to="/profile"
            custom
          >
            <NButton tag="a" :href="href" type="primary" secondary @click="navigate">
              <template #icon>
                <Edit3 :size="14" aria-hidden="true" />
              </template>
              编辑个人资料
            </NButton>
          </RouterLink>
        </div>

        <section class="public-bio-box" aria-label="个人简介">
          <h3>个人简介</h3>
          <p class="bio">{{ profile.userProfile || '暂无个人简介' }}</p>
        </section>
      </div>
    </article>
  </div>
</template>

<style scoped>
.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
}

.public-profile-shell {
  max-width: 760px;
  margin-inline: auto;
}

.public-card {
  overflow: hidden;
  border: 1px solid var(--oj-glass-edge);
  border-radius: 16px;
  background: var(--oj-glass);
  box-shadow: var(--oj-glass-shadow);
  backdrop-filter: blur(14px);
}

.public-cover {
  height: 112px;
  background:
    radial-gradient(circle, rgb(255 255 255 / 28%) 1px, transparent 1.4px) 0 0 / 16px 16px,
    linear-gradient(122deg, #1d53b8, #5742c8 56%, #1485b4);
}

.public-body {
  padding: 0 clamp(18px, 4vw, 32px) clamp(20px, 4vw, 32px);
}

.public-identity {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  gap: 16px;
  margin-top: -42px;
  margin-bottom: 20px;
}

.public-avatar {
  flex: none;
  border: 4px solid var(--oj-surface);
  background: var(--oj-accent-gradient);
  color: #fff;
  font-weight: 750;
  box-shadow: 0 4px 14px rgb(27 42 67 / 22%);
}

.public-name-block {
  flex: 1 1 180px;
  min-width: 0;
  padding-top: 44px;
}

.public-name-block h2 {
  margin: 0 0 4px;
  font-size: 21px;
}

.public-uid {
  display: inline-block;
  padding: 2px 10px;
  border: 1px solid var(--oj-border);
  border-radius: 999px;
  background: var(--oj-subtle);
  color: var(--oj-muted);
  font-size: 12px;
}

.public-bio-box {
  padding: 16px;
  border: 1px solid var(--oj-border);
  border-radius: 12px;
  background: var(--oj-surface);
}

.public-bio-box h3 {
  margin: 0 0 6px;
  color: var(--oj-muted);
  font-size: 12px;
  font-weight: 700;
}

.bio {
  margin: 0;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
</style>
