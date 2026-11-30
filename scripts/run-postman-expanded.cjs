const fs = require('node:fs')
const path = require('node:path')
const newman = require('newman')

const directory = 'docs/下一阶段测试/postman'
const collection = JSON.parse(fs.readFileSync(process.argv[4] || path.join(directory, 'oj-expanded.postman_collection.json')))
const environment = JSON.parse(fs.readFileSync(process.argv[2] || path.join(directory, 'oj-expanded.postman_environment.json')))
const output = process.argv[3] || 'oj-postman-results.csv'
const overrides = {
  baseUrl: process.env.OJ_POSTMAN_BASE_URL,
  accountAdmin: process.env.OJ_POSTMAN_ADMIN_ACCOUNT,
  passwordAdmin: process.env.OJ_POSTMAN_ADMIN_PASSWORD,
  runnerMode: process.env.OJ_POSTMAN_RUNNER_MODE,
}
for (const entry of environment.values) {
  if (overrides[entry.key] !== undefined) entry.value = overrides[entry.key]
}
const cases = collection.item.flatMap((folder) => folder.item).filter((item) => !item.name.startsWith('SETUP-'))
const operations = new Map()
const failed = new Set()
const attempted = new Set()
const skipped = new Map()
let currentItem
let coverage
const startedAt = new Date().toISOString()

function recordError(name) {
  if (name) failed.add(name)
}
function actualTrace(response) {
  return response.headers.get('X-Trace-Id') || ''
}
const blocked = {
  'CE-05': '需要已确认停用的语言编码 disabledLanguage。',
  'ST-05': '需要由当前用户 A 持有的受控待判定记录 pendingSubmitId。',
  'ST-06': '需要由当前用户 A 持有的受控执行中记录 judgingSubmitId。',
  'EG-04': '需要故障注入确认首次响应丢失，并在同一账号、同一题目下提供原键和已受理 ID。',
}
const csv = (fields) => fields.map((field) => {
  const text = String(field ?? '')
  return '"' + text.replace(/"/g, '""') + '"'
}).join(',')

const run = newman.run({
  collection, environment, reporters: [], timeoutRequest: 15000, timeoutScript: 10000,
}, (error, summary) => {
  const records = [
    ['用例编号','场景','请求方法','HTTP 实际状态','业务码','判题状态','断言通过数','断言失败数','最终状态','证据或说明','批次开始 UTC'],
  ]
  const tally = { 通过: 0, 失败: 0, 阻塞: 0 }
  for (const item of cases) {
    const [id] = item.name.split(' ')
    const entry = operations.get(item.name)
    const state = failed.has(item.name) || (attempted.has(item.name) && !entry) ? '失败'
      : entry && entry.passed > 0 ? '通过' : '阻塞'
    tally[state]++
    records.push([id,item.name,item.request.method,entry?.http,entry?.code,entry?.verdict,entry?.passed ?? 0,
                  entry?.failed ?? 0,state,entry?.trace || (state === '阻塞' ? blocked[id] || skipped.get(item.name) || '未取得断言结果' : ''),
                  startedAt])
  }

  const auxiliaryFailures = [...failed].filter((name) => name.startsWith('SETUP-'))
  if (auxiliaryFailures.length) {
    for (const name of auxiliaryFailures) {
      const entry = operations.get(name)
      records.push([name.split(' ')[0], name, '', entry?.http, entry?.code, entry?.verdict,
                    entry?.passed ?? 0, entry?.failed ?? 0, '失败',
                    coverage?.name === name ? coverage.title : entry?.trace, startedAt])
    }
  }

  if (coverage && !failed.has(coverage.name)) {
    const entry = operations.get(coverage.name)
    records.push([coverage.name.split(' ')[0], coverage.name, 'GET', entry?.http, entry?.code, '',
                  entry?.passed ?? 0, entry?.failed ?? 0, '通过', coverage.title, startedAt])
  }

  for (const [name, reason] of skipped) {
    if (name.startsWith('SETUP-05 ')) {
      records.push(['SETUP-05', name, 'POST', '', '', '', 0, 0, '阻塞', reason, startedAt])
    }
  }

  fs.writeFileSync(output, '\uFEFF' + records.map(csv).join('\r\n') + '\r\n')
  console.log(JSON.stringify({ ...tally, 辅助请求失败: auxiliaryFailures.length, 覆盖检查: coverage?.title, 报告: output }))
  if (error || summary?.error || auxiliaryFailures.length || tally.失败) process.exitCode = 1
})
run.on('beforeItem', (_error, args) => { currentItem = args.item?.name })
run.on('console', (_error, args) => {
  if (currentItem && args.messages?.[0] === 'BLOCKED') skipped.set(currentItem, args.messages[1])
})
run.on('request', (error, args) => {
  const name = args.item?.name
  if (!name) return
  attempted.add(name)
  if (error || !args.response) {
    recordError(name)
    return
  }
  let body
  try {
    body = args.response.json()
  } catch {
    body = {}
  }
  const entry = operations.get(name) || { passed: 0, failed: 0 }
  Object.assign(entry, { http: args.response.code, code: body.code,
    verdict: typeof body.data?.status === 'string' ? body.data.status : '', trace: actualTrace(args.response) })
  operations.set(name, entry)
})
run.on('assertion', (error, args) => {
  if (args.skipped) return
  const name = args.item?.name
  if (args.assertion?.startsWith('覆盖检查：')) coverage = { name, title: args.assertion }
  const entry = operations.get(name)
  if (error || args.error) {
    recordError(name)
    if (entry) entry.failed++
  } else if (entry) {
    entry.passed++
  }
})
run.on('exception', (_error, args) => recordError(args?.item?.name))
