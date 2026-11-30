<script setup lang="ts">
import { ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { NButton, NInput } from 'naive-ui'
import { Lock, LogIn, User } from '@lucide/vue'
import AuthLayout from '../components/AuthLayout.vue'
import { RequestError } from '../api/client'
import { returnPath } from '../router'
import { useSessionStore } from '../stores/session'

const store = useSessionStore()
const route = useRoute()
const router = useRouter()
const account = ref('')
const password = ref('')
const error = ref('')
const busy = ref(false)

async function submit() {
  if (busy.value) return
  error.value = ''
  if (!/^[A-Za-z0-9][A-Za-z0-9_.-]{2,63}$/.test(account.value)) {
    error.value = '请输入 3 至 64 位有效账号'
    return
  }
  if (
    Array.from(password.value).length < 8 ||
    new TextEncoder().encode(password.value).length > 72
  ) {
    error.value = '密码至少 8 个字符，最多 72 个 UTF-8 字节'
    return
  }
  busy.value = true
  try {
    await store.login({ userAccount: account.value, userPassword: password.value })
    password.value = ''
    await router.replace(returnPath(route.query.returnTo)).catch(() => {})
  } catch (e) {
    error.value =
      e instanceof RequestError && e.status === 401
        ? '账号或密码错误'
        : e instanceof Error
          ? e.message
          : '登录失败'
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <AuthLayout>
    <form class="login" @submit.prevent="submit">
      <h1>登录</h1>
      <label for="account">账号</label>
      <NInput
        v-model:value="account"
        size="large"
        placeholder="输入账号"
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
        placeholder="输入密码"
        :input-props="{ id: 'password', autocomplete: 'current-password' }"
      >
        <template #prefix>
          <Lock :size="16" aria-hidden="true" />
        </template>
      </NInput>
      <p v-if="error" role="alert">{{ error }}</p>
      <NButton type="primary" size="large" attr-type="submit" :loading="busy">
        <template #icon>
          <LogIn :size="16" aria-hidden="true" />
        </template>
        登录
      </NButton>
      <RouterLink
        v-slot="{ href, navigate }"
        :to="{ path: '/register', query: { returnTo: returnPath(route.query.returnTo) } }"
        custom
      >
        <NButton tag="a" size="large" secondary :href="href" @click="navigate">注册账号</NButton>
      </RouterLink>
    </form>
  </AuthLayout>
</template>
