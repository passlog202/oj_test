import { beforeEach, afterEach, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { RequestError } from '../api/client'
import { SESSION_STORAGE_KEY, useSessionStore } from './session'
import { listQuestions } from '../api/questions'

vi.hoisted(() => vi.stubGlobal('location', new URL('http://localhost')))

function createMemoryStorage(): Storage {
  const data = new Map<string, string>()
  return {
    get length() {
      return data.size
    },
    clear: () => data.clear(),
    getItem: (key: string) => data.get(key) ?? null,
    key: (index: number) => [...data.keys()][index] ?? null,
    removeItem: (key: string) => {
      data.delete(key)
    },
    setItem: (key: string, value: string) => {
      data.set(key, value)
    },
  }
}

beforeEach(() => {
  vi.stubGlobal('localStorage', createMemoryStorage())
  setActivePinia(createPinia())
})

afterEach(() => vi.unstubAllGlobals())

it('keeps invalid credentials on the login form without opening a session', async () => {
  const store = useSessionStore()
  vi.stubGlobal('fetch', async () => new Response('', { status: 401 }))
  await expect(
    store.login({ userAccount: 'test', userPassword: 'test-password' }),
  ).rejects.toMatchObject({ status: 401 })
  expect(store.token).toBeNull()
  expect(store.generation).toBe(0)
})

it('sends the bearer token for protected lists and handles a non-JSON gateway denial', async () => {
  const store = await authenticated()
  const traceId = '3f793350-5b06-4e34-83da-8208983f5cf9'
  let authorization: string | null = null
  vi.stubGlobal('fetch', async (request: Request) => {
    authorization = request.headers.get('authorization')
    return new Response('Forbidden', {
      status: 403,
      headers: { 'X-Trace-Id': traceId, 'Content-Type': 'text/html' },
    })
  })
  await expect(listQuestions(1, new AbortController().signal)).rejects.toMatchObject({
    status: 403,
    detail: { traceId },
  })
  expect(authorization).toBe('Bearer synthetic')
  expect(store.token).toBe('synthetic')
})

it('clears the local session immediately when remote revocation is unavailable', async () => {
  const store = await authenticated()
  vi.stubGlobal('fetch', async () => new Response('', { status: 503 }))
  const result = store.logout()
  expect(store.user).toBeNull()
  expect(localStorage.getItem(SESSION_STORAGE_KEY)).toBeNull()
  await expect(result).rejects.toMatchObject({ status: 503 })
})

it('accepts a successful revocation response and clears the session', async () => {
  const store = await authenticated()
  vi.stubGlobal('fetch', async (request: Request) => {
    expect(request.headers.get('Authorization')).toBe('Bearer synthetic')
    return Response.json({ code: 0, message: 'ok', data: null })
  })
  await expect(store.logout()).resolves.toBeUndefined()
  expect(store.token).toBeNull()
  expect(localStorage.getItem(SESSION_STORAGE_KEY)).toBeNull()
})

async function authenticated() {
  const store = useSessionStore()
  vi.stubGlobal(
    'fetch',
    vi.fn().mockImplementation(() =>
      Response.json({
        code: 0,
        message: 'ok',
        data: {
          token: 'synthetic',
          user: { id: '9007199254740993', userName: 'Test', userRole: 'user' },
        },
      }),
    ),
  )
  await store.login({ userAccount: 'test', userPassword: 'test-password' })
  expect(store.user?.userId).toBe('9007199254740993')
  return store
}

it('keeps the session for forbidden responses and clears it for current unauthorized responses', async () => {
  const store = await authenticated()
  for (const status of [403, 401]) {
    await expect(
      store.read(new AbortController().signal, async () => {
        throw new RequestError('failure', status)
      }),
    ).rejects.toThrow()
    expect(Boolean(store.token)).toBe(status === 403)
  }
})

it('ignores an unauthorized response from a previous session', async () => {
  const store = await authenticated()
  let reject!: (reason: Error) => void
  const pending = store.read(
    new AbortController().signal,
    () =>
      new Promise((_, r) => {
        reject = r
      }),
  )
  await store.login({ userAccount: 'test', userPassword: 'test-password' })
  reject(new RequestError('expired', 401))
  await expect(pending).rejects.toThrow()
  expect(store.token).toBe('synthetic')
})

it('restores a persisted session across store re-creation and clears it on 401', async () => {
  await authenticated()
  // Simulate page reload with a fresh Pinia instance reading from localStorage
  setActivePinia(createPinia())
  const reloaded = useSessionStore()
  expect(reloaded.token).toBe('synthetic')
  expect(reloaded.ready).toBe(false)

  vi.stubGlobal('fetch', async (request: Request) => {
    expect(request.headers.get('Authorization')).toBe('Bearer synthetic')
    return Response.json({
      code: 0,
      message: 'ok',
      data: {
        id: '9007199254740993',
        userAccount: 'test',
        userName: 'RefreshedName',
        userRole: 'admin',
        userAvatar: null,
        userProfile: null,
      },
    })
  })
  await reloaded.restore()
  expect(reloaded.ready).toBe(true)
  expect(reloaded.user?.userName).toBe('RefreshedName')
  expect(reloaded.isAdmin).toBe(true)

  // Simulate another reload when token has expired on server
  setActivePinia(createPinia())
  const expired = useSessionStore()
  vi.stubGlobal('fetch', async () => new Response('', { status: 401 }))
  await expired.restore()
  expect(expired.ready).toBe(true)
  expect(expired.token).toBeNull()
  expect(localStorage.getItem(SESSION_STORAGE_KEY)).toBeNull()
})

it('ignores a queued deletion when another tab has already stored a new session', async () => {
  const events = new EventTarget()
  vi.stubGlobal('window', events)
  const store = await authenticated()
  const next = JSON.stringify({ token: 'replacement', user: store.user })
  localStorage.setItem(SESSION_STORAGE_KEY, next)
  const event = Object.assign(new Event('storage'), { key: SESSION_STORAGE_KEY, newValue: null })
  events.dispatchEvent(event)

  expect(store.token).toBe('replacement')
  expect(localStorage.getItem(SESSION_STORAGE_KEY)).toBe(next)
})

it('does not erase a newer stored session when an old request returns 401 before storage sync', async () => {
  const store = await authenticated()
  const next = JSON.stringify({ token: 'replacement', user: store.user })
  await expect(
    store.read(new AbortController().signal, async () => {
      localStorage.setItem(SESSION_STORAGE_KEY, next)
      throw new RequestError('expired', 401)
    }),
  ).rejects.toMatchObject({ status: 401 })

  expect(localStorage.getItem(SESSION_STORAGE_KEY)).toBe(next)
})
