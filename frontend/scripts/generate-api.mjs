import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { URL } from 'node:url'
import Ajv2020 from 'ajv/dist/2020.js'
import standalone from 'ajv/dist/standalone/index.js'
import openapiTS, { astToString } from 'openapi-typescript'
import ts from 'typescript'
import { parse } from 'yaml'

const contracts = new URL('../../contracts/', import.meta.url)
const output = new URL('../src/api/generated/', import.meta.url)
const publication = parse(
  await readFile(new URL('oj-publication-sandbox.openapi.yaml', contracts), 'utf8'),
)

// Limit browser generation to the published administrator surface and its reachable references.
const publicOperations = new Set([
  'listQuestionDrafts',
  'createQuestionDraft',
  'getQuestionDraft',
  'replaceQuestionDraft',
  'replaceQuestionDraftCases',
  'publishQuestionRevision',
  'takeQuestionOffline',
])
const paths = Object.fromEntries(
  Object.entries(publication.paths).flatMap(([path, item]) => {
    if (!/^\/api\/question(?:\/|$)/.test(path)) return []
    const operations = Object.entries(item).filter(([, operation]) =>
      publicOperations.delete(operation?.operationId),
    )
    if (!operations.length) return []
    return [
      [
        path,
        {
          ...(item.parameters && { parameters: item.parameters }),
          ...Object.fromEntries(operations),
        },
      ],
    ]
  }),
)
if (publicOperations.size) {
  throw new Error('Missing publication operations: ' + [...publicOperations].join(', '))
}
const components = {
  securitySchemes: { bearerAuth: publication.components.securitySchemes.bearerAuth },
}

function collectReferences(value) {
  if (!value || typeof value !== 'object') return
  if (value.$ref) {
    const match = /^#\/components\/([^/]+)\/([^/]+)$/.exec(value.$ref)
    if (!match) throw new Error('Unsupported publication reference: ' + value.$ref)
    const [, group, name] = match
    components[group] ??= {}
    if (!(name in components[group])) {
      const target = publication.components[group]?.[name]
      if (!target) throw new Error('Missing publication component: ' + value.$ref)
      components[group][name] = target
      collectReferences(target)
    }
  }
  Object.values(value).forEach(collectReferences)
}

collectReferences(paths)
const admin = { openapi: publication.openapi, info: publication.info, paths, components }
const schema = JSON.parse(await readFile(new URL('judge-status.schema.json', contracts), 'utf8'))
const ajv = new Ajv2020({ code: { source: true, esm: true, lines: true } })
ajv.addKeyword('x-db-status')
// Keep schema definitions available for $ref resolution without emitting them as payload fields.
function omitSchemaDefinitions(node) {
  if (ts.isIntersectionTypeNode(node)) {
    return ts.factory.updateIntersectionTypeNode(
      node,
      node.types.map((type) => omitSchemaDefinitions(type) ?? type),
    )
  }
  if (!ts.isTypeLiteralNode(node)) return
  const fields = node.members.filter((field) => {
    const name = field.name
    return !name || !(ts.isStringLiteral(name) || ts.isIdentifier(name)) || name.text !== '$defs'
  })
  if (fields.length !== node.members.length) return ts.factory.updateTypeLiteralNode(node, fields)
}
const files = {
  'oj-core.d.ts': astToString(
    await openapiTS(new URL('oj-core.openapi.json', contracts), {
      postTransform: omitSchemaDefinitions,
    }),
  ),
  'oj-question-admin.d.ts': astToString(await openapiTS(admin)),
  'validate-judge-status.mjs': standalone(ajv, ajv.compile(schema)),
}
await mkdir(output, { recursive: true })
for (const [name, content] of Object.entries(files)) {
  await writeFile(new URL(name, output), content.trimEnd() + '\n')
}
