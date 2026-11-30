import MarkdownIt from 'markdown-it'

const markdown = new MarkdownIt()
type Token = ReturnType<typeof markdown.parse>[number]

const SAMPLE_IN_WORDS = [
  '样例输入',
  '示例输入',
  '样本输入',
  '输入样例',
  '输入示例',
  '输入样本',
  'sample\\s+input',
  'example\\s+input',
  '入力例',
]

const SAMPLE_OUT_WORDS = [
  '样例输出',
  '示例输出',
  '样本输出',
  '输出样例',
  '输出示例',
  '输出样本',
  'sample\\s+output',
  'example\\s+output',
  '出力例',
]

const SAMPLE_GENERIC_WORDS = ['样例', '示例', '样本', 'sample', 'example']

function buildSampleRegex(words: string[]) {
  return new RegExp(
    `^(?:${words.join('|')})\\s*#?\\s*(\\d+)?\\s*(?:份副本|份|复制|副本|copy)?\\s*[:：]?$`,
    'i',
  )
}

export const SAMPLE_IN_RE = buildSampleRegex(SAMPLE_IN_WORDS)
export const SAMPLE_OUT_RE = buildSampleRegex(SAMPLE_OUT_WORDS)
const SAMPLE_HEADING_ANY_RE = buildSampleRegex([
  ...SAMPLE_IN_WORDS,
  ...SAMPLE_OUT_WORDS,
  ...SAMPLE_GENERIC_WORDS,
])

function cleanHeadingLabel(raw: string): string {
  return raw
    .trim()
    .replace(/^(\*\*|__)(.+)\1$/, '$2')
    .trim()
}

export function isSampleHeading(raw: string): boolean {
  return SAMPLE_HEADING_ANY_RE.test(cleanHeadingLabel(raw))
}

export function visitQuestionSamples(
  tokens: Token[],
  visit: (number: number, kind: 'input' | 'output', token: Token) => void,
) {
  const next = { input: 1, output: 1 }
  let pending: { number: number; kind: 'input' | 'output' } | undefined

  for (const [index, token] of tokens.entries()) {
    if (token.level !== 0) continue
    if (token.type === 'heading_open' || token.type === 'paragraph_open') {
      const label = cleanHeadingLabel(tokens[index + 1]?.content ?? '')
      const input = SAMPLE_IN_RE.exec(label)
      const output = input ? null : SAMPLE_OUT_RE.exec(label)
      const match = input ?? output
      if (match) {
        const kind = input ? 'input' : 'output'
        const parsedNumber = match[1] ? Number(match[1]) : undefined
        const number =
          parsedNumber !== undefined && Number.isSafeInteger(parsedNumber) && parsedNumber > 0
            ? parsedNumber
            : next[kind]
        next[kind] = Math.max(next[kind], number + 1)
        pending = { number, kind }
      } else if (token.type === 'heading_open') {
        pending = undefined
      }
    }
    if (pending && (token.type === 'fence' || token.type === 'code_block')) {
      visit(pending.number, pending.kind, token)
      pending = undefined
    }
  }
}

export interface QuestionSampleCase {
  number: number
  input?: string
  output?: string
}

export function readQuestionSamples(source: string): QuestionSampleCase[] {
  const cases = new Map<number, QuestionSampleCase>()
  const inputs: Array<{ number: number; content: string }> = []
  const outputs: Array<{ number: number; content: string }> = []

  visitQuestionSamples(markdown.parse(source, {}), (number, kind, token) => {
    const sample = cases.get(number) ?? { number }
    sample[kind] = token.content
    cases.set(number, sample)
    if (kind === 'input') inputs.push({ number, content: token.content })
    else outputs.push({ number, content: token.content })
  })

  const pairedByNumber = [...cases.values()].sort((a, b) => a.number - b.number)

  // Fallback sequential pairing when numbering between inputs and outputs was inconsistent
  const hasBrokenPairs =
    inputs.length > 0 &&
    inputs.length === outputs.length &&
    pairedByNumber.some((item) => item.input === undefined || item.output === undefined)

  if (hasBrokenPairs) {
    return inputs.map((inp, idx) => ({
      number: idx + 1,
      input: inp.content,
      output: outputs[idx]?.content,
    }))
  }

  return pairedByNumber
}
