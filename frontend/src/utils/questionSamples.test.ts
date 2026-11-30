import { describe, expect, it } from 'vitest'
import {
  SAMPLE_IN_RE,
  SAMPLE_OUT_RE,
  isSampleHeading,
  readQuestionSamples,
} from './questionSamples'

describe('questionSamples', () => {
  it.each([
    '样例输入 1',
    '示例输入 1',
    '样本输入 1',
    '输入样例 2',
    '输入示例 2',
    '输入样本 3',
    '示例输入 1份',
    '示例输入 1复制',
    '示例输入 1份副本',
    'Sample Input #3:',
    'Example Input 1：',
    '入力例 1',
  ])('recognizes sample input heading: %s', (heading) => {
    expect(SAMPLE_IN_RE.test(heading)).toBe(true)
    expect(isSampleHeading(heading)).toBe(true)
  })

  it.each([
    '样例输出 1',
    '示例输出 1',
    '样本输出 1',
    '输出样例 2',
    '输出示例 2',
    '输出样本 3',
    '样本输出 1份副本',
    'Sample Output 3',
    'Example Output #2:',
    '出力例 1',
  ])('recognizes sample output heading: %s', (heading) => {
    expect(SAMPLE_OUT_RE.test(heading)).toBe(true)
    expect(isSampleHeading(heading)).toBe(true)
  })

  it('pairs machine-translated headings like 示例输入 1 + 样本输出 1 (ARC215 C)', () => {
    const md = [
      '### 示例输入 1',
      '',
      '```text',
      '3',
      '4',
      '```',
      '',
      '### 样本输出 1',
      '',
      '```text',
      '2',
      '3',
      '2',
      '```',
      '',
      '### 输入示例 2份副本',
      '',
      '```text',
      '10 20',
      '```',
      '',
      '### 输出示例 2',
      '',
      '    30',
    ].join('\n')

    expect(readQuestionSamples(md)).toEqual([
      { number: 1, input: '3\n4\n', output: '2\n3\n2\n' },
      { number: 2, input: '10 20\n', output: '30\n' },
    ])
  })

  it('falls back to sequential pairing when numbering between input and output mismatches', () => {
    const md = [
      '**样本输入 1**',
      '',
      '```',
      '5',
      '```',
      '',
      '**样本输出 2**',
      '',
      '```',
      '25',
      '```',
    ].join('\n')

    expect(readQuestionSamples(md)).toEqual([{ number: 1, input: '5\n', output: '25\n' }])
  })
})
