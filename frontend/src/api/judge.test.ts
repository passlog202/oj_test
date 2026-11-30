import { beforeEach, it, expect, vi } from 'vitest'
import { setActivePinia, createPinia } from 'pinia'
import { useSessionStore } from '../stores/session'
import { submitCode, querySubmission } from './judge'
import { statusLabels, type StatusName } from '../utils/status'
vi.hoisted(() => vi.stubGlobal('location', new URL('http://localhost')))
const signal = new AbortController().signal
beforeEach(() => {
  setActivePinia(createPinia())
  useSessionStore().token = 'synthetic'
})
it('sends the original source and key and rejects a mismatched receipt', async () => {
  const code = '  class Main {}\n',
    key = 'one-intent'
  const requests: Request[] = []
  vi.stubGlobal('fetch', async (request: Request) => {
    requests.push(request)
    return Response.json(
      { code: 0, message: 'ok', data: { submitId: '9007199254740993' } },
      {
        status: 202,
        headers: {
          Location: '/api/judge/status/' + (requests.length === 1 ? '1' : '9007199254740993'),
        },
      },
    )
  })
  await expect(submitCode('1', 'python', code, key, signal)).rejects.toMatchObject({
    kind: 'protocol',
  })
  await expect(submitCode('1', 'python', code, key, signal)).resolves.toBe('9007199254740993')
  for (const request of requests) {
    expect(request.headers.get('Idempotency-Key')).toBe(key)
    expect(await request.json()).toEqual({ questionId: '1', language: 'python', code })
  }
})
it('rejects unrelated IDs and invalid terminal results', async () => {
  for (const data of [
    { submitId: '2', status: 'PENDING', judgeInfo: null },
    { submitId: '1', status: 'ACCEPTED', judgeInfo: null },
  ]) {
    vi.stubGlobal('fetch', async () => Response.json({ code: 0, message: 'ok', data }))
    await expect(querySubmission('1', false, signal)).rejects.toMatchObject({ kind: 'protocol' })
  }
})

const statuses = Object.keys(statusLabels) as StatusName[]
it.each(statuses)(
  'validates the complete %s response and rejects invalid result fields',
  async (status) => {
    const metrics = status === 'SYSTEM_ERROR' ? null : 0
    const judgeInfo =
      status === 'PENDING' || status === 'JUDGING'
        ? null
        : {
            reasonCode: status === 'SYSTEM_ERROR' ? 'QUEUE_TIMEOUT' : status,
            message: 'synthetic',
            time: metrics,
            memory: metrics,
            passedCount: metrics,
            totalCount: metrics,
          }
    const data = { submitId: '9223372036854775807', status, judgeInfo }
    vi.stubGlobal('fetch', async () => Response.json({ code: 0, message: 'ok', data }))
    await expect(querySubmission(data.submitId, false, signal)).resolves.toMatchObject({
      status: data,
    })
    const invalid = { ...data, judgeInfo: judgeInfo ? { ...judgeInfo, reasonCode: 'INVALID' } : {} }
    vi.stubGlobal('fetch', async () => Response.json({ code: 0, message: 'ok', data: invalid }))
    await expect(querySubmission(data.submitId, false, signal)).rejects.toMatchObject({
      kind: 'protocol',
    })
  },
)
