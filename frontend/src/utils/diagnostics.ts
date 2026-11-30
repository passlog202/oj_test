import { RequestError } from '../api/client'

type Category =
  'page-error' | 'app-error' | 'script-error' | 'unhandled-rejection' | 'resource-error'
const reported = new WeakSet<object>()

export function reportError(category: Category, cause: unknown) {
  if (cause instanceof RequestError && cause.detail.cause === 'abort') return false
  if (cause instanceof DOMException && cause.name === 'AbortError') return false
  if (typeof cause === 'object' && cause !== null) {
    if (reported.has(cause)) return false
    reported.add(cause)
  }
  console.error({ level: 'error', category, time: new Date().toISOString() })
  return true
}
