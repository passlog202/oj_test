<script setup lang="ts">
import { ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { NButton, NInput } from 'naive-ui'
import { CheckCircle2, Lock, Smile, User, UserPlus } from '@lucide/vue'
import AuthLayout from '../components/AuthLayout.vue'
import { register } from '../api/auth'
import { RequestError } from '../api/client'
import { useSessionStore } from '../stores/session'

const route = useRoute()
const router = useRouter()
const session = useSessionStore()
const account = ref('')
const password = ref('')
const confirmation = ref('')
const name = ref('')
const error = ref('')
const done = ref(false)
const busy = ref(false)

const loginRoute = {
  path: '/login',
  query: typeof route.query.returnTo === 'string' ? { returnTo: route.query.returnTo } : {},
}

function validate() {
  if (!/^[A-Za-z0-9][A-Za-z0-9_.-]{2,63}$/.test(account.value)) {
    error.value = '请输入 3 至 64 位有效账号'
    return false
  }
  if (
    Array.from(password.value).length < 8 ||
    new TextEncoder().encode(password.value).length > 72
  ) {
    error.value = '密码至少 8 个字符，最多 72 个 UTF-8 字节'
    return false
  }
  if (password.value !== confirmation.value) {
    error.value = '两次输入的密码不一致'
    return false
  }
  if (Array.from(name.value.trim()).length > 100) {
    error.value = '昵称最多 100 个字符'
    return false
  }
  return true
}

async function submit() {
  if (busy.value) return
  error.value = ''
  if (!validate()) return
  busy.value = true
  try {
    const userName = name.value.trim()
    const issued = await register({
      userAccount: account.value,
      userPassword: password.value,
      ...(userName ? { userName } : {}),
    })
    password.value = ''
    confirmation.value = ''
    if (issued) {
      session.establishSession(issued)
      const target =
        typeof route.query.returnTo === 'string' && route.query.returnTo.startsWith('/')
          ? route.query.returnTo
          : '/questions'
      await router.replace(target)
      return
    }
    done.value = true
  } catch (e) {
    error.value =
      e instanceof RequestError && e.detail.reasonCode === 'ACCOUNT_EXISTS'
        ? '账号已存在'
        : e instanceof Error
          ? e.message
          : '注册失败'
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <AuthLayout>
    <form v-if="!done" class="login" @submit.prevent="submit">
      <h1>注册</h1>
      <label for="account">账号</label>
      <NInput
        v-model:value="account"
        size="large"
        placeholder="3-64 位字母、数字或 ._-"
        :input-props="{ id: 'account', autocomplete: 'username' }"
      >
        <template #prefix>
          <User :size="16" aria-hidden="true" />
        </template>
      </NInput>
      <label for="password">密码</label>
      <NInput
        v-model:value="password"
        size="large"
        type="password"
        show-password-on="click"
        placeholder="至少 8 个字符"
        :input-props="{ id: 'password', autocomplete: 'new-password' }"
      >
        <template #prefix>
          <Lock :size="16" aria-hidden="true" />
        </template>
      </NInput>
      <label for="confirmation">确认密码</label>
      <NInput
        v-model:value="confirmation"
        size="large"
        type="password"
        show-password-on="click"
        placeholder="再次输入密码"
        :input-props="{ id: 'confirmation', autocomplete: 'new-password' }"
      >
        <template #prefix>
          <Lock :size="16" aria-hidden="true" />
        </template>
      </NInput>
      <label for="name">昵称（可选）</label>
      <NInput
        v-model:value="name"
        size="large"
        placeholder="公开展示名称"
        :input-props="{ id: 'name', autocomplete: 'nickname' }"
      >
        <template #prefix>
          <Smile :size="16" aria-hidden="true" />
        </template>
      </NInput>
      <p v-if="error" role="alert">{{ error }}</p>
      <NButton type="primary" size="large" attr-type="submit" :loading="busy">
        <template #icon>
          <UserPlus :size="16" aria-hidden="true" />
        </template>
        注册
      </NButton>
      <RouterLink class="auth-secondary-link" :to="loginRoute">已有账号？返回登录</RouterLink>
    </form>
    <section v-else class="login" style="justify-items: center; text-align: center; gap: 14px">
      <div class="page-state-icon">
        <CheckCircle2 :size="28" aria-hidden="true" />
      </div>
      <h1 style="margin: 0">注册成功</h1>
      <p>账号 {{ account }} 已创建，请登录后再提交代码。</p>
      <RouterLink v-slot="{ href, navigate }" :to="loginRoute" custom>
        <NButton tag="a" :href="href" type="primary" size="large" block @click="navigate">
          前往登录
        </NButton>
      </RouterLink>
    </section>
  </AuthLayout>
</template>
