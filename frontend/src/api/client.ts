import createClient from 'openapi-fetch'
import { z } from 'zod'
import type { paths } from './generated/oj-core'
import type { paths as AdminPaths } from './generated/oj-question-admin'

export class RequestError extends Error {
  constructor(
    message: string,
    readonly status?: number,
    readonly kind: 'api' | 'network' | 'protocol' = 'api',
    readonly detail: {
      code?: number
      reasonCode?: string
      traceId?: string
      retryAfterSeconds?: number
      cause?: 'timeout' | 'offline' | 'connection' | 'abort'
    } = {},
  ) {
    super(message)
  }
}
export { id } from './types'
const options = { baseUrl: location.origin, fetch: transport }
export const core = createClient<paths>(options)
export const admin = createClient<AdminPaths>(options)
export function responseTraceId(response: Response) {
  const result = z.uuidv4().safeParse(response.headers.get('x-trace-id'))
  return result.success ? result.data : undefined
}
function isJson(response: Response) {
  return (
    response.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase() ===
    'application/json'
  )
}

export function requestNetworkError(signal: AbortSignal) {
  if (signal.aborted) {
    const timeout = signal.reason?.name === 'TimeoutError'
    return new RequestError(timeout ? '请求超时，请重试' : '请求已取消', undefined, 'network', {
      cause: timeout ? 'timeout' : 'abort',
    })
  }
  const offline = globalThis.navigator?.onLine === false
  return new RequestError(offline ? '网络连接已断开' : '连接失败，请重试', undefined, 'network', {
    cause: offline ? 'offline' : 'connection',
  })
}

async function transport(request: Request) {
  const started = performance.now()
  let response: Response
  try {
    response = await fetch(request)
  } catch {
    throw requestNetworkError(request.signal)
  }
  const traceId = responseTraceId(response)
  if (import.meta.env.DEV && import.meta.env.VITE_DEBUG_API === 'true') {
    console.debug({
      level: 'debug',
      category: 'api-response',
      time: new Date().toISOString(),
      httpStatus: response.status,
      durationMs: Math.round(performance.now() - started),
      traceId,
    })
  }
  if (!response.ok) {
    const messages: Record<number, string> = {
      400: '请求参数无效',
      401: '身份验证失败',
      403: '无权访问此资源',
      404: '资源不存在或已不可用',
      429: '请求频繁，请稍后重试',
      503: '服务暂时不可用，请稍后重试',
    }
    const body = isJson(response) ? await response.json().catch(() => null) : null
    const seconds = response.headers.get('retry-after')
    const retry = seconds && /^\d+$/.test(seconds) ? Number(seconds) : undefined
    throw new RequestError(
      messages[response.status] ?? '请求失败，请重试',
      response.status,
      'api',
      {
        code: typeof body?.code === 'number' ? body.code : undefined,
        reasonCode: typeof body?.data?.reasonCode === 'string' ? body.data.reasonCode : undefined,
        retryAfterSeconds: Number.isSafeInteger(retry) ? retry : undefined,
        traceId,
      },
    )
  }
  return response
}

export function unpack<T>(result: { data?: string; response: Response }, schema: z.ZodType<T>): T {
  try {
    if (!isJson(result.response)) throw Error()
    return z
      .object({ code: z.literal(0), message: z.string(), data: schema })
      .parse(JSON.parse(result.data ?? '')).data
  } catch {
    throw new RequestError('服务端响应格式异常', result.response.status, 'protocol', {
      traceId: responseTraceId(result.response),
    })
  }
}

export function paginated<T>(row: z.ZodType<T>) {
  return z.object({
    current: z.number().int().positive(),
    pageSize: z.number().int().min(1).max(100),
    total: z.number().int().nonnegative(),
    records: z.array(row),
  })
}
