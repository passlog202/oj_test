import { defineStore } from 'pinia'
import { computed, onScopeDispose, ref } from 'vue'
import { z } from 'zod'
import {
  fetchSessionProfile,
  login as requestLogin,
  revokeSession,
  type Credentials,
  type SessionUser,
} from '../api/auth'
import { RequestError, requestNetworkError } from '../api/client'
import { userId } from '../api/types'

export const SESSION_STORAGE_KEY = 'oj-session'

const storedSessionSchema = z.object({
  token: z.string().min(1),
  user: z
    .object({
      userId,
      userName: z.string(),
      role: z.enum(['user', 'admin']),
    })
    .nullable(),
})

function hasLocalStorage() {
  try {
    return (
      typeof globalThis.localStorage !== 'undefined' &&
      typeof globalThis.localStorage.getItem === 'function' &&
      typeof globalThis.localStorage.setItem === 'function' &&
      typeof globalThis.localStorage.removeItem === 'function'
    )
  } catch {
    return false
  }
}

function readStoredSession(): { token: string; user: SessionUser | null } | null {
  if (!hasLocalStorage()) return null
  try {
    const raw = globalThis.localStorage.getItem(SESSION_STORAGE_KEY)
    if (!raw) return null
    const parsed = storedSessionSchema.safeParse(JSON.parse(raw))
    return parsed.success ? parsed.data : null
  } catch {
    return null
  }
}

function writeStoredSession(token: string | null, user: SessionUser | null) {
  if (!hasLocalStorage()) return
  try {
    if (token) {
      globalThis.localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify({ token, user }))
    } else {
      globalThis.localStorage.removeItem(SESSION_STORAGE_KEY)
    }
  } catch {
    // Ignore quota or restricted storage failures.
  }
}

export const useSessionStore = defineStore('session', () => {
  const initial = readStoredSession()
  const token = ref<string | null>(initial?.token ?? null)
  const user = ref<SessionUser | null>(initial?.user ?? null)
  const ready = ref(!token.value)
  const generation = ref(0)
  let lifetime = new AbortController()
  let restoreTask: Promise<void> | null = null

  function replaceSession(next: { token: string; user: SessionUser | null } | null) {
    lifetime.abort()
    lifetime = new AbortController()
    generation.value++
    token.value = next?.token ?? null
    user.value = next?.user ?? null
    ready.value = true
  }

  function clearSession() {
    const previous = token.value
    replaceSession(null)
    if (previous && readStoredSession()?.token === previous) writeStoredSession(null, null)
  }

  function persistProfile(profile: SessionUser) {
    user.value = profile
    if (token.value && readStoredSession()?.token === token.value) {
      writeStoredSession(token.value, profile)
    }
  }

  function updateUserName(id: string, userName: string) {
    if (user.value?.userId === id) persistProfile({ ...user.value, userName })
  }

  function establishSession(data: { token: string; user: SessionUser }) {
    replaceSession(data)
    writeStoredSession(data.token, data.user)
  }

  async function login(body: Credentials) {
    const started = generation.value
    const data = await requestLogin(body)
    if (started !== generation.value) throw new RequestError('会话已变更')
    establishSession(data)
  }

  async function read<T>(
    signal: AbortSignal,
    send: (options: {
      headers: { Authorization: string }
      signal: AbortSignal
      parseAs: 'text'
    }) => Promise<T>,
    timeoutMs = 10000,
  ) {
    const started = generation.value
    if (!token.value) throw new RequestError('请先登录', 401)
    const requestSignal = AbortSignal.any([signal, lifetime.signal, AbortSignal.timeout(timeoutMs)])
    try {
      const result = await send({
        headers: { Authorization: 'Bearer ' + token.value },
        signal: requestSignal,
        parseAs: 'text',
      })
      if (requestSignal.aborted) throw requestNetworkError(requestSignal)
      return result
    } catch (error) {
      if (started === generation.value && error instanceof RequestError && error.status === 401)
        clearSession()
      if (!(error instanceof RequestError) && (requestSignal.aborted || error instanceof TypeError))
        throw requestNetworkError(requestSignal)
      throw error
    }
  }

  async function restore() {
    if (ready.value || !token.value) {
      ready.value = true
      return
    }
    if (restoreTask) return restoreTask
    const started = generation.value
    const controller = new AbortController()
    restoreTask = (async () => {
      try {
        const refreshed = await fetchSessionProfile(controller.signal)
        if (started === generation.value && token.value) {
          persistProfile(refreshed)
        }
      } catch (error) {
        if (
          started === generation.value &&
          error instanceof RequestError &&
          (error.status === 401 || error.status === 404)
        ) {
          clearSession()
        }
      } finally {
        if (started === generation.value) {
          ready.value = true
        }
        restoreTask = null
      }
    })()
    return restoreTask
  }

  async function logout() {
    const previous = token.value
    clearSession()
    if (previous) await revokeSession(previous)
  }

  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    const syncSession = (event: StorageEvent) => {
      if (event.key !== SESSION_STORAGE_KEY && event.key !== null) return
      if (event.storageArea && event.storageArea !== window.localStorage) return
      // A queued storage event may describe a value that has already been replaced.
      const current = readStoredSession()
      if ((current?.token ?? null) !== token.value) {
        replaceSession(current)
      } else if (current) {
        user.value = current.user
      }
    }
    window.addEventListener('storage', syncSession)
    onScopeDispose(() => window.removeEventListener('storage', syncSession))
  }

  return {
    token,
    user,
    ready,
    generation,
    isAdmin: computed(() => user.value?.role === 'admin'),
    login,
    establishSession,
    logout,
    restore,
    updateUserName,
    read,
  }
})
