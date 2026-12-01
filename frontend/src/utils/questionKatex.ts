import { katex } from '@mdit/plugin-katex'

export function installQuestionMath(parser: Parameters<typeof katex>[0]) {
  parser.use(katex, {
    delimiters: 'all',
    output: 'mathml',
    throwOnError: false,
    trust: false,
    maxSize: 20,
    maxExpand: 200,
  })
}
