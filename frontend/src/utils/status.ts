import type { components } from '../api/generated/oj-core'

export type StatusName = components['schemas']['StatusName']
export const statusLabels: Record<StatusName, string> = {
  PENDING: '等待判题',
  JUDGING: '判题中',
  ACCEPTED: '通过',
  WRONG_ANSWER: '答案错误',
  COMPILE_ERROR: '编译错误',
  RUNTIME_ERROR: '运行错误',
  TIME_LIMIT_EXCEEDED: '超出时间限制',
  MEMORY_LIMIT_EXCEEDED: '超出内存限制',
  SYSTEM_ERROR: '系统错误',
  OUTPUT_LIMIT_EXCEEDED: '超出输出限制',
  COMPILE_LIMIT_EXCEEDED: '超出编译限制',
}
