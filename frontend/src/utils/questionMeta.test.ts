import { describe, expect, it } from 'vitest'
import {
  cleanQuestionTags,
  detectQuestionSource,
  extractSourceUrl,
  formatMemoryLimit,
  formatTimeLimit,
  parseSmartQuery,
  splitQuestionTitle,
  stripImportedStatementMeta,
} from './questionMeta'

describe('questionMeta', () => {
  it('splits bracketed contest titles cleanly', () => {
    expect(splitQuestionTitle('[ARC215 - C] Strong 姓氏')).toEqual({
      code: 'ARC215 · C',
      contest: 'ARC215',
      index: 'C',
      name: 'Strong 姓氏',
    })
    expect(splitQuestionTitle('普通两数之和')).toEqual({
      code: '',
      contest: '',
      index: '',
      name: '普通两数之和',
    })
  })

  it('removes redundant difficulty and source tags', () => {
    expect(cleanQuestionTags(['AtCoder', 'ARC', '困难', '贪心', 'DP', '贪心'])).toEqual([
      '贪心',
      'DP',
    ])
  })

  it('detects contest source from title or tags', () => {
    expect(detectQuestionSource('[ABC176 - A] Takoyaki', ['入门'])).toBe('ABC')
    expect(detectQuestionSource('Custom Title', ['AtCoder', 'PAST'])).toBe('PAST')
  })

  it('formats time and memory limits for humans', () => {
    expect(formatTimeLimit(2000)).toBe('2 s')
    expect(formatTimeLimit(1500)).toBe('1.5 s')
    expect(formatTimeLimit(250)).toBe('250 ms')
    expect(formatMemoryLimit(262144)).toBe('256 MiB')
    expect(formatMemoryLimit(65536)).toBe('64 MiB')
    expect(formatMemoryLimit(512)).toBe('512 KiB')
  })

  it('extracts source URL and strips conflicting imported limit line', () => {
    const raw = [
      '- **原题链接**：[https://atcoder.jp/contests/arc215/tasks/arc215_c?lang=en](https://atcoder.jp/contests/arc215/tasks/arc215_c?lang=en)',
      '- **限制**：时间限制2秒 / 内存限制1024 MiB',
      '',
      '### 问题陈述',
      '',
      '正文内容。',
    ].join('\n')

    expect(extractSourceUrl(raw)).toBe('https://atcoder.jp/contests/arc215/tasks/arc215_c?lang=en')
    const stripped = stripImportedStatementMeta(raw, { stripSourceLink: true })
    expect(stripped).not.toContain('1024 MiB')
    expect(stripped).not.toContain('原题链接')
    expect(stripped).toContain('### 问题陈述')
  })

  it('parses smart search queries', () => {
    expect(parseSmartQuery('#499')).toEqual({ questionId: '499', keyword: '' })
    expect(parseSmartQuery('tag:贪心')).toEqual({ tag: '贪心', keyword: '' })
    expect(parseSmartQuery('ABC176')).toEqual({ keyword: 'ABC176' })
  })
})
