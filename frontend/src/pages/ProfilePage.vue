<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { NAvatar, NButton, NInput, NSkeleton, NTag, useMessage } from 'naive-ui'
import { Check, Copy, ExternalLink, RotateCcw, Save } from '@lucide/vue'
import { getCurrentUser, updateProfile } from '../api/auth'
import { useSessionStore } from '../stores/session'
import { avatarUrl } from '../utils/avatarUrl'

const session = useSessionStore()
const message = useMessage()
const controller = new AbortController()
const profile = ref<Awaited<ReturnType<typeof getCurrentUser>>>()
const name = ref('')
const avatar = ref('')
const bio = ref('')
const loading = ref(true)
const saving = ref(false)
const error = ref('')
const notice = ref('')

const displayName = computed(() => name.value.trim() || profile.value?.userName || '')
const previewAvatar = computed(() => avatarUrl(avatar.value))
const bioLength = computed(() => Array.from(bio.value).length)
const edited = computed(() => {
  const current = profile.value
  return (
    current &&
    (name.value !== current.userName ||
      avatar.value !== (current.userAvatar ?? '') ||
      bio.value !== (current.userProfile ?? ''))
  )
})

function reset() {
  if (profile.value) applyProfile(profile.value)
  error.value = ''
  notice.value = ''
}

async function copyAccount() {
  if (!profile.value) return
  try {
    await navigator.clipboard.writeText(profile.value.userAccount)
    message.success('已复制账号')
  } catch {
    message.error('复制失败，可选中账号后手动复制')
  }
}

function applyProfile(value: Awaited<ReturnType<typeof getCurrentUser>>) {
  profile.value = value
  name.value = value.userName
  avatar.value = value.userAvatar ?? ''
  bio.value = value.userProfile ?? ''
  session.updateUserName(value.userId, value.userName)
}

async function load() {
  loading.value = true
  error.value = ''
  try {
    const result = await getCurrentUser(controller.signal)
    if (!controller.signal.aborted) applyProfile(result)
  } catch (cause) {
    if (!controller.signal.aborted)
      error.value = cause instanceof Error ? cause.message : '加载失败'
  } finally {
    loading.value = false
  }
}

async function save() {
  const current = profile.value
  if (saving.value || !current) return
  error.value = ''
  notice.value = ''
  const userName = name.value.trim()
  const userAvatar = avatar.value.trim()
  if (
    !userName ||
    Array.from(userName).length > 100 ||
    Array.from(userAvatar).length > 1024 ||
    bioLength.value > 512
  ) {
    error.value = '昵称须为 1 至 100 个字符，头像地址最多 1024 个字符，简介最多 512 个字符。'
    return
  }
  saving.value = true
  try {
    const updated = await updateProfile(
      { userName, userAvatar: userAvatar || null, userProfile: bio.value || null },
      controller.signal,
    )
    if (!controller.signal.aborted) {
      applyProfile({ ...current, ...updated })
      notice.value = '资料已保存。'
    }
  } catch (cause) {
    if (!controller.signal.aborted)
      error.value = cause instanceof Error ? cause.message : '保存失败'
  } finally {
    saving.value = false
  }
}

onMounted(load)
onBeforeUnmount(() => controller.abort())
</script>

<template>
  <div class="profile-center">
    <header class="profile-heading">
      <h1>个人资料中心</h1>
      <p>编辑昵称、头像和简介，并预览公开资料的展示内容。</p>
    </header>
    <div v-if="!profile" class="profile-editor profile-loading">
      <template v-if="loading">
        <NSkeleton text style="width: 40%; height: 24px" />
        <NSkeleton text style="width: 100%" :repeat="4" />
        <p role="status" class="sr-only">正在加载资料…</p>
      </template>
      <p v-if="error" role="alert">{{ error }}</p>
      <NButton v-if="!loading" type="primary" @click="load">重试</NButton>
    </div>
    <div v-else class="profile-grid">
      <aside class="profile-preview" aria-label="个人资料预览">
        <div class="profile-cover"></div>
        <div class="preview-body">
          <div class="preview-identity">
            <NAvatar
              round
              :size="82"
              :src="previewAvatar"
              :img-props="{ alt: '', referrerpolicy: 'no-referrer' }"
              class="preview-avatar"
              >{{ Array.from(displayName)[0] }}</NAvatar
            >
            <h2>{{ displayName }}</h2>
            <span class="profile-role">{{ profile.role === 'admin' ? '管理员' : '用户' }}</span>
          </div>
          <div class="profile-account">
            <dl>
              <dt>系统账号</dt>
              <dd>{{ profile.userAccount }}</dd>
            </dl>
            <NButton size="tiny" secondary @click="copyAccount">
              <template #icon>
                <Copy :size="12" aria-hidden="true" />
              </template>
              复制账号
            </NButton>
          </div>
          <div class="profile-preview-bio">
            <h3>个人简介</h3>
            <p>{{ bio.trim() ? bio : '暂无个人简介' }}</p>
          </div>
          <RouterLink class="public-profile-link" :to="`/users/${profile.userId}`">
            <span>查看公开资料</span>
            <ExternalLink :size="14" aria-hidden="true" />
          </RouterLink>
        </div>
      </aside>
      <form class="profile-editor" aria-labelledby="profile-editor-title" @submit.prevent="save">
        <div class="profile-editor-heading">
          <h2 id="profile-editor-title">基本资料编辑</h2>
          <div class="editor-status-row">
            <NTag v-if="edited" size="small" round type="warning" :bordered="false"
              >有未保存修改</NTag
            >
            <span v-else>修改内容会在名片中实时预览</span>
          </div>
        </div>
        <div class="profile-field">
          <label for="profile-name">昵称</label>
          <NInput
            v-model:value="name"
            size="large"
            :disabled="saving"
            :input-props="{ id: 'profile-name' }"
          />
        </div>
        <div class="profile-field">
          <label for="profile-avatar">头像地址</label>
          <div class="avatar-field">
            <NInput
              v-model:value="avatar"
              size="large"
              :disabled="saving"
              placeholder="输入图片链接，留空时显示昵称首字"
              :input-props="{ id: 'profile-avatar' }"
            />
            <NButton size="large" :disabled="saving || !avatar" @click="avatar = ''">清空</NButton>
          </div>
        </div>
        <div class="profile-field">
          <div class="bio-label">
            <label for="profile-bio">个人简介</label>
            <span id="profile-bio-count" :class="{ 'bio-over-limit': bioLength > 512 }"
              >{{ bioLength }} / 512</span
            >
          </div>
          <NInput
            v-model:value="bio"
            type="textarea"
            :autosize="{ minRows: 3, maxRows: 7 }"
            :disabled="saving"
            :input-props="{ id: 'profile-bio', 'aria-describedby': 'profile-bio-count' }"
          />
        </div>
        <p v-if="error" class="profile-feedback" role="alert">{{ error }}</p>
        <p v-if="notice" class="profile-feedback profile-notice" role="status">
          <Check :size="15" aria-hidden="true" />
          <span>{{ notice }}</span>
        </p>
        <div class="profile-actions">
          <NButton secondary :disabled="saving || !edited" @click="reset">
            <template #icon>
              <RotateCcw :size="14" aria-hidden="true" />
            </template>
            撤销修改
          </NButton>
          <NButton class="profile-save" type="primary" attr-type="submit" :loading="saving">
            <template #icon>
              <Save :size="14" aria-hidden="true" />
            </template>
            保存资料
          </NButton>
        </div>
      </form>
    </div>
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

.profile-center {
  max-width: 1120px;
  margin-inline: auto;
}

.profile-heading {
  margin-bottom: var(--oj-space-6);
}

.profile-heading h1 {
  margin-bottom: 4px;
}

.profile-heading p {
  margin: 0;
  color: var(--oj-muted);
}

.profile-grid {
  display: grid;
  grid-template-columns: minmax(17rem, 1fr) minmax(0, 2fr);
  align-items: start;
  gap: var(--oj-space-6);
}

.profile-preview,
.profile-editor {
  min-width: 0;
  border: 1px solid var(--oj-glass-edge);
  border-radius: 16px;
  background: var(--oj-glass);
  box-shadow: var(--oj-glass-shadow);
  backdrop-filter: blur(16px);
}

.profile-preview {
  overflow: hidden;
}

.profile-cover {
  height: 98px;
  background:
    radial-gradient(circle, rgb(255 255 255 / 32%) 1px, transparent 1.4px) 0 0 / 15px 15px,
    linear-gradient(117deg, #245fc9, #624bda 53%, #168cba);
}

.preview-body {
  padding: 0 var(--oj-space-6) var(--oj-space-6);
}

.preview-identity {
  position: relative;
  display: grid;
  justify-items: center;
  gap: var(--oj-space-2);
  margin-top: -43px;
  text-align: center;
}

.preview-avatar {
  border: 4px solid var(--oj-surface);
  background: var(--oj-accent-gradient);
  color: white;
  box-shadow: 0 3px 12px rgb(41 67 151 / 22%);
  font-weight: 750;
}

.preview-identity h2 {
  margin: 4px 0 0;
  font-size: 18px;
}

.profile-role {
  padding: 2px 11px;
  border: 1px solid var(--oj-border);
  border-radius: 999px;
  background: var(--oj-subtle);
  color: var(--oj-link);
  font-size: 12px;
  font-weight: 650;
}

.profile-account {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--oj-space-2);
  margin-block: var(--oj-space-6) var(--oj-space-4);
  padding: var(--oj-space-3);
  border: 1px solid var(--oj-border);
  border-radius: 10px;
  background: var(--oj-subtle);
}

.profile-account dl,
.profile-account dd,
.profile-preview-bio h3,
.profile-preview-bio p {
  margin: 0;
}

.profile-account dt,
.profile-preview-bio h3 {
  color: var(--oj-muted);
  font-size: 12px;
  font-weight: 600;
}

.profile-account dd {
  font: 13px/1.55 var(--oj-code-font);
}

.profile-preview-bio {
  padding-block: var(--oj-space-4);
  border-top: 1px solid var(--oj-border);
}

.profile-preview-bio p {
  margin-top: 4px;
  white-space: pre-wrap;
}

.public-profile-link {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  width: 100%;
  padding: 9px var(--oj-space-3);
  border: 1px solid var(--oj-border);
  border-radius: 10px;
  background: var(--oj-surface);
  text-align: center;
  text-decoration: none;
  font-weight: 650;
}

.public-profile-link:hover {
  border-color: var(--oj-link);
}

.profile-editor {
  display: grid;
  gap: var(--oj-space-4);
  padding: clamp(18px, 3vw, 30px);
}

.profile-loading {
  max-width: 36rem;
}

.profile-editor-heading,
.bio-label,
.profile-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--oj-space-2);
}

.profile-editor-heading,
.bio-label {
  justify-content: space-between;
}

.profile-editor-heading {
  padding-bottom: var(--oj-space-4);
  border-bottom: 1px solid var(--oj-border);
}

.profile-editor-heading h2 {
  margin: 0;
  padding-inline-start: 10px;
  border-inline-start: 4px solid var(--oj-link);
  line-height: 1.3;
}

.profile-editor-heading span,
.bio-label span {
  color: var(--oj-muted);
  font-size: 12px;
}

.bio-label span {
  font-family: var(--oj-code-font);
  font-variant-numeric: tabular-nums;
}

.bio-label .bio-over-limit {
  color: var(--oj-error);
}

.profile-field {
  display: grid;
  gap: 6px;
}

.profile-field label {
  font-size: 14px;
  font-weight: 650;
}

.avatar-field {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: var(--oj-space-2);
}

.profile-actions {
  justify-content: flex-end;
  gap: var(--oj-space-3);
  padding-top: var(--oj-space-2);
}

.profile-save:not(:disabled) {
  background: var(--oj-accent-gradient);
  color: #fff;
  box-shadow: 0 3px 10px var(--oj-control-glow);
}

.profile-feedback {
  margin: 0;
}

.profile-notice {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 8px 12px;
  border-radius: 8px;
  background: var(--oj-success-bg);
  color: var(--oj-success);
  font-size: 13px;
  font-weight: 600;
}

@media (max-width: 767px) {
  .profile-grid {
    grid-template-columns: minmax(0, 1fr);
    gap: var(--oj-space-4);
  }

  .profile-actions {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
</style>
