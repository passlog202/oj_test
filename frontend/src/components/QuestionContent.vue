<script setup lang="ts">
import { computed, shallowRef, watch } from 'vue'
import MarkdownIt from 'markdown-it'
import DOMPurify from 'dompurify'
import { tex } from '@mdit/plugin-tex'
import { useMessage } from 'naive-ui'
import { stripImportedStatementMeta } from '../utils/questionMeta'
import { isSampleHeading, visitQuestionSamples } from '../utils/questionSamples'

const message = useMessage()

async function copySample(event: MouseEvent) {
  if (!(event.target instanceof Element)) return
  const button = event.target.closest('button.sample-copy')
  const code = button?.closest('.statement-sample')?.querySelector('code')
  if (!code) return
  try {
    await navigator.clipboard.writeText(code.textContent ?? '')
    message.success('已复制样例')
  } catch {
    message.error('复制失败，请选中样例文本后手动复制')
  }
}

const props = withDefaults(
  defineProps<{
    source: string
    stripMeta?: boolean
  }>(),
  {
    stripMeta: false,
  },
)

type MathInstaller = typeof import('../utils/questionKatex').installQuestionMath

function createMarkdown(installMath?: MathInstaller) {
  const markdown = new MarkdownIt({ html: false, linkify: true })
  const formatMarkdown = new MarkdownIt('zero')
  for (const parser of [markdown, formatMarkdown]) {
    if (installMath) {
      installMath(parser)
    } else {
      parser.use(tex, { delimiters: 'all', render: () => '' })
      // Keep the original delimiters visible until the formula renderer is ready.
      for (const type of ['math_inline', 'math_block']) {
        parser.renderer.rules[type] = (tokens, index, _options, env) => {
          const token = tokens[index]
          if (!token) return ''
          if (env) env.hasMath = true
          const closing = token.markup.replace('(', ')').replace('[', ']')
          const literal = parser.utils.escapeHtml(token.markup + token.content + closing)
          return type === 'math_block' ? `<pre>${literal}</pre>\n` : literal
        }
      }
    }
  }

  const formatHeading =
    /^(?:输入(?:数据)?(?:格式|说明)?|输出(?:数据)?(?:格式|说明)?|(?:input|output)(?: (?:format|specification))?|入力(?:形式)?|出力(?:形式)?)[:：]?$/i

  // Imported statements use preformatted blocks for I/O notation as well as literal samples.
  markdown.core.ruler.after('inline', 'statement_format', ({ tokens }) => {
    visitQuestionSamples(tokens, (_number, _kind, token) => {
      token.type = 'statement_sample'
    })
    let inFormatSection = false
    for (const [index, token] of tokens.entries()) {
      if (token.level !== 0) continue
      if (token.type === 'heading_open' || token.type === 'paragraph_open') {
        const label = (tokens[index + 1]?.content ?? '')
          .trim()
          .replace(/^(?:\*\*|__)(.+)(?:\*\*|__)$/, '$1')
        if (formatHeading.test(label)) inFormatSection = true
        else if (token.type === 'heading_open' || isSampleHeading(label)) inFormatSection = false
      }
      if (!inFormatSection) continue
      const plainFence =
        token.type === 'fence' && /^(?:text|txt|plain|plaintext)?$/i.test(token.info.trim())
      if (plainFence || token.type === 'code_block') token.type = 'statement_format'
    }
  })
  markdown.renderer.rules.statement_format = (tokens, index, _options, env) => {
    const token = tokens[index]
    if (!token) return ''
    const lines = token.content.split('\n')
    const html = lines.map((line) => formatMarkdown.renderInline(line, env)).join('\n')
    return `<pre class="statement-format">${html}</pre>\n`
  }
  markdown.renderer.rules.statement_sample = (tokens, index) => {
    const source = markdown.utils.escapeHtml(tokens[index]?.content ?? '')
    return `<div class="statement-sample"><button class="sample-copy" type="button">复制</button><pre tabindex="0"><code>${source}</code></pre></div>\n`
  }
  return markdown
}

const basicMarkdown = createMarkdown()
const mathMarkdown = shallowRef<ReturnType<typeof createMarkdown>>()
const normalizedSource = computed(() =>
  props.stripMeta
    ? stripImportedStatementMeta(props.source, { stripSourceLink: true })
    : stripImportedStatementMeta(props.source, { stripSourceLink: false }),
)

const rendered = computed(() => {
  const env = { hasMath: false }
  const parser = mathMarkdown.value ?? basicMarkdown
  return {
    html: parser.render(normalizedSource.value, env),
    needsMath: !mathMarkdown.value && env.hasMath,
  }
})

watch(
  () => rendered.value.needsMath,
  async (needed) => {
    if (!needed) return
    try {
      const { installQuestionMath } = await import('../utils/questionKatex')
      mathMarkdown.value = createMarkdown(installQuestionMath)
    } catch {
      // The already-rendered statement still exposes the original formula text.
    }
  },
  { immediate: true, flush: 'post' },
)

const content = computed(() =>
  DOMPurify.sanitize(rendered.value.html, {
    ALLOWED_TAGS: [
      'p',
      'div',
      'button',
      'pre',
      'code',
      'ul',
      'ol',
      'li',
      'strong',
      'em',
      'a',
      'h1',
      'h2',
      'h3',
      'h4',
      'blockquote',
      'hr',
      'br',
      'table',
      'thead',
      'tbody',
      'tr',
      'td',
      'th',
      'span',
      'math',
      'semantics',
      'mi',
      'mn',
      'mo',
      'mtext',
      'mspace',
      'mrow',
      'msub',
      'msup',
      'msubsup',
      'mfrac',
      'msqrt',
      'mroot',
      'mover',
      'munder',
      'munderover',
      'mtable',
      'mtr',
      'mtd',
      'mlabeledtr',
      'menclose',
      'mstyle',
      'mpadded',
      'mphantom',
    ],
    ALLOWED_ATTR: [
      'href',
      'type',
      'tabindex',
      'title',
      'class',
      'display',
      'mathvariant',
      'mathcolor',
      'mathbackground',
      'mathsize',
      'displaystyle',
      'scriptlevel',
      'stretchy',
      'symmetric',
      'fence',
      'separator',
      'accent',
      'accentunder',
      'largeop',
      'movablelimits',
      'linethickness',
      'width',
      'height',
      'depth',
      'lspace',
      'rspace',
      'voffset',
      'notation',
      'columnalign',
      'columnspacing',
      'rowspacing',
      'columnlines',
      'rowlines',
    ],
    ADD_FORBID_CONTENTS: ['annotation'],
  }),
)
</script>

<template>
  <article class="question-content" @click="copySample">
    <div v-html="content"></div>
  </article>
</template>

<style scoped>
.question-content {
  overflow-wrap: anywhere;
  line-height: 1.75;
}

.question-content :deep(pre),
.question-content :deep(.katex-block),
.question-content :deep(math[display='block']) {
  max-width: 100%;
  overflow-x: auto;
}

.question-content :deep(:is(h2, h3, h4)) {
  position: relative;
  margin-block: 1.4em 0.55em;
  padding-inline-start: 13px;
}

.question-content :deep(:is(h2, h3, h4))::before {
  position: absolute;
  inset: 0.18em auto 0.18em 0;
  width: 4px;
  border-radius: 4px;
  background: var(--oj-accent-gradient);
  content: '';
}

.question-content :deep(:is(pre, .statement-sample)) {
  border: 1px solid var(--oj-border);
  border-radius: 8px;
  background: var(--oj-code-surface);
}

.question-content :deep(pre) {
  padding: 12px 14px;
  font: 13px/1.6 var(--oj-code-font);
}

.question-content :deep(.statement-sample) {
  position: relative;
  margin-block: 0.65rem 1rem;
}

.question-content :deep(.statement-sample pre) {
  margin: 0;
  padding: 2.25rem 14px 12px;
  border: 0;
  background: transparent;
}

.question-content :deep(.sample-copy) {
  position: absolute;
  inset: 6px 7px auto auto;
}

.question-content :deep(code) {
  font-family: var(--oj-code-font);
}

.question-content :deep(:not(pre) > code) {
  padding: 0.12em 0.4em;
  border-radius: 4px;
  background: var(--oj-subtle);
  font-size: 0.9em;
}

.question-content :deep(blockquote) {
  margin: 0.9rem 0;
  padding: 0.5rem 1rem;
  border-inline-start: 3px solid var(--oj-link);
  border-radius: 0 8px 8px 0;
  background: var(--oj-subtle);
  color: var(--oj-muted);
}

.question-content :deep(table) {
  display: block;
  max-width: 100%;
  overflow-x: auto;
  border-collapse: collapse;
  margin-block: 1rem;
}

.question-content :deep(th),
.question-content :deep(td) {
  padding: 8px 12px;
  border: 1px solid var(--oj-border);
  text-align: left;
}

.question-content :deep(th) {
  background: var(--oj-subtle);
  font-weight: 650;
}

.question-content :deep(.katex:not(.katex-block .katex, .statement-format .katex)) {
  border-radius: 4px;
  padding-inline: 0.16em;
  background: var(--oj-formula-highlight);
}
</style>
