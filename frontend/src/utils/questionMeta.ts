export const QUESTION_NAV_CONTEXT_KEY = 'oj-question-nav-context'
export const LAST_VISITED_QUESTION_KEY = 'oj-last-visited-question'

export interface ParsedQuestionTitle {
  /** Formatted source badge text, e.g. "ARC215 · C" or "ABC176" */
  code: string
  /** Contest identifier, e.g. "ARC215" */
  contest: string
  /** Problem index inside contest, e.g. "C" */
  index: string
  /** Clean problem name without bracket prefix */
  name: string
}

const BRACKET_CONTEST_RE = /^\[\s*([^\]\-·]+?)\s*(?:[-·]\s*([^\]]+?))?\s*\]\s*(.+)$/s

export function splitQuestionTitle(raw: string): ParsedQuestionTitle {
  const trimmed = raw.trim()
  const match = BRACKET_CONTEST_RE.exec(trimmed)
  if (!match) {
    return { code: '', contest: '', index: '', name: trimmed }
  }
  const contest = (match[1] ?? '').trim()
  const index = (match[2] ?? '').trim()
  const name = (match[3] ?? '').trim()
  const code = index ? `${contest} · ${index}` : contest
  return { code, contest, index, name: name || trimmed }
}

const DIFFICULTY_WORDS = new Set(['简单', '中等', '困难', 'Easy', 'Medium', 'Hard'])
const SOURCE_WORDS = new Set([
  'AtCoder',
  'atcoder',
  'ABC',
  'ARC',
  'AGC',
  'AHC',
  'ADT',
  'AWC',
  'PAST',
])

export function cleanQuestionTags(tags: readonly string[]): string[] {
  const seen = new Set<string>()
  const result: string[] = []
  for (const raw of tags) {
    const tag = raw.trim()
    if (!tag || seen.has(tag)) continue
    if (DIFFICULTY_WORDS.has(tag) || SOURCE_WORDS.has(tag)) continue
    // Also skip exact contest code tags like "ARC215" or "ABC176"
    if (/^(?:ABC|ARC|AGC|AHC|ADT|AWC|PAST)\d+$/i.test(tag)) continue
    seen.add(tag)
    result.push(tag)
  }
  return result
}

export const SOURCE_CATEGORIES = ['ABC', 'ARC', 'ADT', 'AWC', 'PAST'] as const
export type SourceCategory = (typeof SOURCE_CATEGORIES)[number]

export function detectQuestionSource(title: string, tags: readonly string[]): string {
  const parsed = splitQuestionTitle(title)
  const upperContest = parsed.contest.toUpperCase()
  for (const prefix of ['ABC', 'ARC', 'AGC', 'AHC', 'ADT', 'AWC', 'PAST']) {
    if (upperContest.startsWith(prefix)) return prefix
  }
  for (const tag of tags) {
    const upper = tag.trim().toUpperCase()
    if (['ABC', 'ARC', 'AGC', 'AHC', 'ADT', 'AWC', 'PAST'].includes(upper)) {
      return upper
    }
  }
  if (tags.some((t) => t.toLowerCase() === 'atcoder')) return 'AtCoder'
  return ''
}

export function formatTimeLimit(ms: number): string {
  if (ms >= 1000 && ms % 1000 === 0) return `${ms / 1000} s`
  if (ms >= 1000 && ms % 100 === 0) return `${(ms / 1000).toFixed(1)} s`
  return `${ms} ms`
}

export function formatMemoryLimit(kib: number): string {
  if (kib >= 1024 * 1024 && kib % (1024 * 1024) === 0) {
    return `${kib / (1024 * 1024)} GiB`
  }
  if (kib >= 1024) {
    const mib = kib / 1024
    return `${Number.isInteger(mib) ? mib : mib.toFixed(1)} MiB`
  }
  return `${kib} KiB`
}

const SOURCE_URL_LINE_RE =
  /^[ \t]*[-*][ \t]+(?:\*\*|__)?(?:原题链接|题目链接|原文链接|Source|Original(?:\s+Link)?)(?:\*\*|__)?[ \t]*[:：][ \t]*(?:\[[^\]]*\]\((https?:\/\/[^)\s]+)\)|(https?:\/\/\S+))[ \t]*$/im

const LIMIT_BULLET_LINE_RE =
  /^[ \t]*[-*][ \t]+(?:\*\*|__)?(?:限制|时间与内存限制|运行限制|Limits?)(?:\*\*|__)?[ \t]*[:：][ \t]*.*(?:时间限制|内存限制|Time\s*Limit|Memory\s*Limit).*$/gim

export function extractSourceUrl(content: string): string | null {
  const match = SOURCE_URL_LINE_RE.exec(content)
  const url = match?.[1] ?? match?.[2] ?? null
  if (!url) return null
  try {
    const parsed = new URL(url)
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed.href : null
  } catch {
    return null
  }
}

export function stripImportedStatementMeta(
  content: string,
  options: { stripSourceLink?: boolean } = {},
): string {
  let cleaned = content.replace(LIMIT_BULLET_LINE_RE, '')
  if (options.stripSourceLink) {
    cleaned = cleaned.replace(SOURCE_URL_LINE_RE, '')
  }
  return cleaned.replace(/^\n{2,}/, '').trimStart() ? cleaned.replace(/\n{3,}/g, '\n\n') : content
}

export interface ParsedSmartQuery {
  questionId?: string
  tag?: string
  keyword: string
}

export function parseSmartQuery(input: string): ParsedSmartQuery {
  const trimmed = input.trim()
  if (!trimmed) return { keyword: '' }

  const idMatch = /^#(\d{1,19})$/.exec(trimmed)
  if (idMatch?.[1]) {
    return { questionId: idMatch[1], keyword: '' }
  }

  const tagMatch = /^tag[:：]\s*(.+)$/i.exec(trimmed)
  if (tagMatch?.[1]) {
    return { tag: tagMatch[1].trim(), keyword: '' }
  }

  return { keyword: trimmed }
}
