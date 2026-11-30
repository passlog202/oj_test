import { createPinia, setActivePinia } from 'pinia'
import { ref } from 'vue'
import { beforeEach, expect, it, vi } from 'vitest'
import { RequestError } from '../api/client'
import { submitCode } from '../api/judge'
import { submitId } from '../api/types'
import type { LanguageCode } from '../utils/languages'
import { useSubmitCode } from './useSubmitCode'

vi.hoisted(() => vi.stubGlobal('location', new URL('http://localhost')))
vi.mock('vue', async (importOriginal) => ({
  ...(await importOriginal<typeof import('vue')>()),
  onBeforeUnmount: () => {},
}))
vi.mock('../api/judge', () => ({ submitCode: vi.fn() }))
const send = vi.mocked(submitCode)
beforeEach(() => {
  setActivePinia(createPinia())
  send.mockReset()
})

it('replays the same source and key after a timeout and allocates a new key after changing languages or editing', async () => {
  const source = ref('  class Main {}\n')
  const language = ref<LanguageCode>('python')
  const form = useSubmitCode('9007199254740993', source, language)
  send
    .mockRejectedValueOnce(new RequestError('超时', undefined, 'network', { cause: 'timeout' }))
    .mockResolvedValue(submitId.parse('123'))
  await form.submit()
  expect(form.retry.value?.source).toBe(source.value)
  await expect(form.submit()).resolves.toBe('123')
  expect(send.mock.calls[1]?.slice(0, 4)).toEqual(send.mock.calls[0]?.slice(0, 4))
  expect(form.canSubmit.value).toBe(false)
  language.value = 'cpp'
  await expect(form.submit()).resolves.toBe('123')
  expect(send.mock.calls[2]?.[3]).not.toBe(send.mock.calls[0]?.[3])
  expect(send.mock.calls[2]?.[1]).toBe('cpp')
  expect(send.mock.calls[2]?.[2]).toBe(source.value)
})

it('allows 65536 UTF-8 bytes and blocks the next byte', () => {
  const source = ref('测'.repeat(21845) + 'a')
  const form = useSubmitCode('1', source, ref('java'))
  expect(form.bytes.value).toBe(65536)
  expect(form.canSubmit.value).toBe(true)
  source.value += 'b'
  expect(form.bytes.value).toBe(65537)
  expect(form.canSubmit.value).toBe(false)
})
