const fs = require('node:fs')
const path = require('node:path')
const { Collection } = require('postman-collection')
const { credentialsSetup } = require('./postman-credentials.cjs')

const dir = process.argv[2] || 'docs/下一阶段测试/postman'
const baseUrl = process.argv[3] || 'https://4173-agrazeq3vcccoxmmlcebyi7bpe.instabox.tech'
const release = process.argv[4]
const releases = {
  '3.0': {
    collectionId: 'c48557c1-0297-4721-a5cb-c659fd7048b7',
    environmentId: 'da545923-dd4d-4b2f-bb72-fdbeeba5c89c',
  },
  '4.0': {
    collectionId: '085df7ec-48cb-45d8-a498-b1a6e15a8493',
    environmentId: '8a5d3223-c681-4f75-a4de-f50c0c1fcc8c',
    reportCoverage: true,
  },
  '5.0': {
    collectionId: '88f2c86d-3bd4-4adf-9e83-287e96472f50',
    environmentId: 'dea58b68-ecbd-4e61-b2c1-38c688382369',
    reportCoverage: true,
  },
}
if (release && !Object.hasOwn(releases, release)) throw new Error('Unsupported Postman release: ' + release)
const variant = releases[release]
const reportCoverage = variant?.reportCoverage
const controlledCases = new Set(['CE-05', 'ST-05', 'ST-06', 'EG-04'])
const prefix = variant ? 'qa-v' + release.split('.')[0] : 'qa'
const titlePrefix = prefix.toUpperCase()
const runnerInput = variant ? '34 17' : '1 2'
const expectedOutput = variant ? '51' : '3'
const fileStem = variant ? 'oj-expanded-v' + release : 'oj-expanded'
const schema = 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json'
const groups = new Map()
const roleToken = { A: 'tokenA', B: 'tokenB', admin: 'tokenAdmin' }
const save = (name, value) => `pm.collectionVariables.set(${JSON.stringify(name)}, String(${value}));`
const expect = (expression, value) => `pm.expect(${expression}).to.eql(${JSON.stringify(value)});`
const get = (name) => `pm.collectionVariables.get(${JSON.stringify(name)})`
const variable = (name) => '{{' + name + '}}'
const endpoint = (part) => '/api/' + part
const bodyFrom = (body, bodyVariables, bodyFields) => ({ body, bodyVariables, bodyFields })
const read = (name) => `pm.variables.get(${JSON.stringify(name)})`
const account = (role, accountVariable = 'account' + role) => bodyFrom({
  userAccount: 'qa-example-' + role.toLowerCase(), userPassword: 'Example-Password-9',
}, [accountVariable, 'password' + role], {
  userAccount: read(accountVariable), userPassword: read('password' + role),
})
const question = (difficulty, label = 'primary', extra = {}) => bodyFrom({
  title: titlePrefix + '-' + label + '-example',
  content: '读取两个整数并输出它们的和。',
  tags: [prefix + '-' + label + '-example'],
  difficulty, ...extra,
}, ['runId'], {
  title: JSON.stringify(titlePrefix + '-' + label + '-') + ' + ' + read('runId'),
  tags: '[' + JSON.stringify(prefix + '-' + label + '-') + ' + ' + read('runId') + ']',
})
const normalCode = 'public class Main { public static void main(String[] args) { var in = new java.util.Scanner(System.in); System.out.println(in.nextInt() + in.nextInt()); } }'
const fixtureCode = 'public class Main { public static void main(String[] args) { } } // OJ_FIXTURE_ECHO'
const submitBody = (code, disabled = false) => bodyFrom(
  { questionId: '1001', language: disabled ? 'python' : 'java', code: code ?? normalCode },
  ['questionId', ...(!code ? ['judgeCode'] : []), ...(disabled ? ['disabledLanguage'] : [])],
  { questionId: read('questionId'), ...(!code && { code: read('judgeCode') }),
    ...(disabled && { language: read('disabledLanguage') }) },
)
const specPath = path.join(dir, fileStem + '.postman_collection.json')
let nextSetup = 0

function item(group, id, name, method, uri, opts = {}) {
  const { role, status = 200, body, bodyVariables = [], bodyFields, headers = {}, checks = [], setup = [],
    guard, block, description, poll = false } = opts
  const key = id || `SETUP-${String(++nextSetup).padStart(2, '0')}`
  const title = `${key} ${name}`
  const scripts = []
  const placeholders = [uri, ...Object.values(headers)].flatMap((text) =>
    [...text.matchAll(/\{\{([A-Za-z][A-Za-z0-9]*)\}\}/g)].map((match) => match[1]))
  const required = [...new Set(['baseUrl', ...(role ? [roleToken[role]] : []), ...placeholders, ...bodyVariables])]
  const prerequisites = [...setup]
  if (block) prerequisites.push(`console.log("BLOCKED", ${JSON.stringify(block)}); pm.execution.skipRequest(); return;`)
  if (guard) prerequisites.push(`if (!(${guard})) { console.log("BLOCKED", "场景前置条件未满足"); pm.execution.skipRequest(); return; }`)
  prerequisites.push(
    `const missing = ${JSON.stringify(required)}.filter((name) => {`,
    '  const value = pm.variables.get(name);',
    '  return value === undefined || value === null || String(value).trim() === "" || String(value).includes("{{");',
    '});',
    'if (missing.length) { console.log("BLOCKED", "缺少变量: " + missing.join(", ")); pm.execution.skipRequest(); return; }',
  )
  if (bodyFields) {
    prerequisites.push(
      'const requestBody = JSON.parse(pm.request.body.raw);',
      ...Object.entries(bodyFields).map(([key, value]) => `requestBody[${JSON.stringify(key)}] = ${value};`),
      String.raw`const raw = JSON.stringify(requestBody).replaceAll("{{", "\\u007b\\u007b");`,
      'pm.request.body.update({ mode: "raw", raw });',
    )
  }
  scripts.push({ listen: 'prerequest', script: { exec: prerequisites } })
  const test = poll ? [
    'const payload = pm.response.json();',
    'const state = payload.data && payload.data.status;',
    'const tries = Number(pm.collectionVariables.get("pollTries") || 0) + 1;',
    'if (pm.response.code === 200 && ["PENDING", "JUDGING"].includes(state) && tries < 45) {',
    save('pollTries', 'tries'),
    `  pm.execution.setNextRequest(${JSON.stringify(title)});`,
    '  setTimeout(() => {}, 700);',
    '} else {',
    save('pollTries', '0'),
  ] : []
  test.push(`pm.test(${JSON.stringify(title)}, () => {`,
    `  pm.response.to.have.status(${status});`,
    '  const result = pm.response.json();',
    `  pm.expect(result.code).to.eql(${status < 400 ? 0 : status * 100});`,
    '  const data = result.data;',
    ...checks.map((check) => '  ' + check),
    ...(reportCoverage && id ? ['  ' + save('qaPassed-' + id, '"1"')] : []),
    '});')
  if (poll) test.push('}')
  scripts.push({ listen: 'test', script: { exec: test } })
  const request = {
    method,
    url: '{{baseUrl}}' + uri,
    header: Object.entries({ ...(body !== undefined && { 'Content-Type': 'application/json' }), ...headers })
      .map(([key, value]) => ({ key, value })),
    auth: role ? { type: 'bearer', bearer: [{ key: 'token', value: variable(roleToken[role]), type: 'string' }] }
               : { type: 'noauth' },
    description: description || block || (bodyFields
      ? 'Body 显示具体示例。发送前使用本轮数据构造请求，前置条件不足时跳过。'
      : guard ? '前置条件不足时跳过。' : ''),
    ...(body !== undefined && { body: { mode: 'raw', raw: typeof body === 'string' ? body : JSON.stringify(body, null, 2),
                                        options: { raw: { language: 'json' } } } }),
  }
  if (!groups.has(group)) groups.set(group, [])
  groups.get(group).push({ name: title, request, event: scripts })
}

const setupGroup = '01 自动准备账号与访问令牌'
const initial = [
  'const guid = pm.variables.replaceIn("{{$guid}}").replace(/-/g, "").slice(0, 16);',
  'pm.collectionVariables.clear();',
  save('runId', 'guid'),
  save('accountA', JSON.stringify(prefix + '-a-') + ' + guid'),
  save('accountB', JSON.stringify(prefix + '-b-') + ' + guid'),
  save('passwordA', '"Qatest-" + guid + "-A7"'), save('passwordB', '"Qatest-" + guid + "-B8"'),
  save('missingAccount', JSON.stringify(prefix + '-absent-') + ' + guid'),
  save('originalKey', JSON.stringify(prefix + '-original-') + ' + guid'),
  save('judgeInput', `pm.environment.get("runnerMode") === "fixtures" ? "${expectedOutput}" : "${runnerInput}"`),
  save('judgeCode', `pm.environment.get("runnerMode") === "fixtures" ? ${JSON.stringify(fixtureCode)} : ${JSON.stringify(normalCode)}`),
]
for (const role of ['A', 'B']) {
  item(setupGroup, null, '注册合成用户 ' + role, 'POST', endpoint('user/register'), {
    ...account(role), setup: role === 'A' ? initial : [],
  })
  item(setupGroup, null, '登录合成用户 ' + role, 'POST', endpoint('user/login'), {
    ...account(role),
    checks: ['pm.expect(data.token).to.be.a("string").and.not.empty;', save('token' + role, 'data.token'),
             save('userId' + role, 'data.user.id')],
  })
}
item(setupGroup, null, '登录测试管理员', 'POST', endpoint('user/login'), {
  body: { userAccount: 'qa-example-admin', userPassword: 'Example-Password-9' },
  description: 'Body 显示示例账号和密码。在当前 Postman 环境填写 accountAdmin 和 passwordAdmin。发送前校验并编码环境值。',
  setup: [
    'pm.collectionVariables.unset("tokenAdmin");',
    ...(reportCoverage ? [save('qaAdminState', '"未通过本地格式校验"')] : []),
    ...credentialsSetup('Admin'),
    ...(reportCoverage ? [save('qaAdminState', '"已发送，尚未验证管理员会话"')] : []),
  ],
  checks: [expect('data.user.userRole', 'admin'), 'pm.expect(data.token).to.be.a("string").and.not.empty;',
           ...(reportCoverage ? [save('qaAdminState', '"管理员会话已验证"')] : []),
           save('tokenAdmin', 'data.token')],
})

const inputGroup = '02 等价类与读取边界'
const loginUri = endpoint('user/login')
const questionList = endpoint('question/list')
item(inputGroup, 'EQ-01', '账号大小写归一', 'POST', loginUri, {
  ...account('A', 'uppercaseA'),
  setup: [save('uppercaseA', 'String(' + get('accountA') + ' || "").toUpperCase()')],
  checks: ['pm.expect(data.user.id).to.eql(' + get('userIdA') + ');', save('tokenA', 'data.token')],
})
item(inputGroup, 'EQ-02', '账号字符非法', 'POST', loginUri, {
  body: { userAccount: 'abc!', userPassword: 'ValidFormat-9' }, status: 400,
})
item(inputGroup, 'EQ-03', '账号不存在', 'POST', loginUri, {
  ...bodyFrom({ userAccount: 'qa-example-absent', userPassword: 'ValidFormat-9' }, ['missingAccount'], {
    userAccount: read('missingAccount'),
  }), status: 401,
})
item(inputGroup, 'EQ-04', '缺失密码', 'POST', loginUri, {
  ...bodyFrom({ userAccount: 'qa-example-a' }, ['accountA'], { userAccount: read('accountA') }), status: 400,
})
item(inputGroup, 'EQ-05', '无匹配标签', 'GET', questionList + '?tag=' + prefix + '-none-{{runId}}', {
  role: 'A', checks: [expect('data.records', [])],
})
for (const [index, size] of [0, 1, 100, 101].entries()) {
  const valid = size >= 1 && size <= 100
  item(inputGroup, 'BV-0' + (index + 1), '分页数量 ' + size, 'GET', questionList + '?current=1&pageSize=' + size, {
    role: 'A', status: valid ? 200 : 400,
    checks: valid ? [expect('data.pageSize', size), `pm.expect(data.records.length).to.be.at.most(${size});`] : [],
  })
}

const pubGroup = '03 建题、发布与提交'
const questionId = '{{questionId}}'
const questionDraft = endpoint('question/' + questionId + '/draft')
const publication = endpoint('question/' + questionId + '/publish')
const statusUri = endpoint('judge/status/{{submitId}}')
const submitUri = endpoint('judge/submit')
const version = (name) => 'Number(' + read(name) + ')'
const draftBody = bodyFrom({
  expectedDraftVersion: 1, timeLimitMs: 1000, memoryLimitKiB: 65536,
  cases: [{ input: runnerInput, expectedOutput }],
}, ['draftVersion', 'judgeInput'], {
  expectedDraftVersion: version('draftVersion'),
  cases: '[{ input: ' + read('judgeInput') + ', expectedOutput: ' + JSON.stringify(expectedOutput) + ' }]',
})
const publicationBody = bodyFrom({ expectedDraftVersion: 2, expectedPublicationVersion: 0 },
  ['draftVersion', 'publicationVersion'], {
    expectedDraftVersion: version('draftVersion'), expectedPublicationVersion: version('publicationVersion'),
  })
const offlineBody = (name) => bodyFrom({ expectedPublicationVersion: 1 }, [name], {
  expectedPublicationVersion: version(name),
})
const metadata = [save('questionId', 'data.questionId'), save('draftVersion', 'data.draftVersion'),
                  save('publicationVersion', 'data.publicationVersion')]
const phase = (name) => `${get('questionPhase')} === ${JSON.stringify(name)}`
const resetQuestion = ['questionId', 'draftVersion', 'publicationVersion', 'questionPhase']
  .map((key) => `pm.collectionVariables.unset(${JSON.stringify(key)});`)
const boundaryBasis = phase('published') + ' && ' + get('submitId')
const accepted = [`pm.expect(data.submitId).to.be.a("string").and.not.empty;`,
  `pm.expect(pm.response.headers.get("Location")).to.eql("/api/judge/status/" + data.submitId);`]

item(pubGroup, 'ST-01', '创建草稿', 'POST', endpoint('question'), {
  role: 'admin', status: 201, ...question(0), setup: resetQuestion,
  checks: [expect('data.publicationStatus', 'DRAFT'), expect('data.draftVersion', 1), expect('data.publicationVersion', 0), ...metadata, save('questionPhase', '"draft"')],
})
item(pubGroup, null, '写入固定用例', 'PUT', questionDraft + '/cases', {
  role: 'admin', ...draftBody, guard: phase('draft'),
  checks: [expect('data.caseCount', 1), save('draftVersion', 'data.draftVersion'), save('questionPhase', '"ready"')],
})
item(pubGroup, 'ST-02', '发布草稿', 'POST', publication, {
  role: 'admin', ...publicationBody, guard: phase('ready'),
  checks: [expect('data.publicationStatus', 'PUBLISHED'), 'pm.expect(data.publishedRevisionId).to.be.a("string");',
           ...metadata, save('questionPhase', '"published"')],
})
item(pubGroup, 'EG-01', '拒绝旧草稿版本', 'PUT', questionDraft, {
  role: 'admin', status: 409, guard: phase('published'), ...question(0, 'stale', { expectedDraftVersion: 1 }),
})
item(pubGroup, null, '确认旧版本请求未改写草稿', 'GET', endpoint('question/admin/' + questionId + '/draft'), {
  role: 'admin', checks: [`pm.expect(data.title).to.eql("${titlePrefix}-primary-" + ${get('runId')});`],
})
item(pubGroup, 'EG-02', '拒绝无效 JSON', 'POST', loginUri, {
  status: 400, body: '{"userAccount":"qa-malformed","userPassword":"ValidFormat-9"',
})
item(pubGroup, 'EG-03', '拒绝非法题目 ID', 'GET', endpoint('question/abc'), { role: 'A', status: 400 })
item(pubGroup, 'CE-01', '新键提交已发布题目', 'POST', submitUri, {
  role: 'A', status: 202, ...submitBody(), guard: phase('published'), headers: { 'Idempotency-Key': '{{originalKey}}' },
  checks: [...accepted, save('submitId', 'data.submitId')],
})
for (const [index, bytes] of [65535, 65536, 65537].entries()) {
  const code = normalCode + ' //' + 'x'.repeat(bytes - normalCode.length - 3)
  if (Buffer.byteLength(code, 'utf8') !== bytes) throw new Error('Wrong byte fixture')
  item(pubGroup, 'BV-0' + (index + 5), `源码 ${bytes} 字节`, 'POST', submitUri, {
    role: 'A', status: bytes <= 65536 ? 202 : 400, ...submitBody(code), guard: boundaryBasis,
    headers: { 'Idempotency-Key': '{{$guid}}' }, checks: bytes <= 65536 ? accepted : [],
  })
}
for (const [index, size] of [64, 65].entries()) {
  const key = prefix + '-{{runId}}-' + 'x'.repeat(size - prefix.length - 18)
  item(pubGroup, 'BV-0' + (index + 8), `幂等键 ${size} 字符`, 'POST', submitUri, {
    role: 'A', status: size === 64 ? 202 : 400, ...submitBody(), guard: boundaryBasis,
    headers: { 'Idempotency-Key': key }, checks: size === 64 ? accepted : [],
  })
}
item(pubGroup, 'CE-05', '停用语言拒绝新提交', 'POST', submitUri, {
  role: 'A', status: 400, ...submitBody(normalCode, true),
  headers: { 'Idempotency-Key': '{{$guid}}' },
  guard: boundaryBasis + ' && pm.environment.get("disabledLanguage")',
  checks: [expect('data.reasonCode', 'LANGUAGE_UNAVAILABLE')],
})

const statusGroup = '04 判定表与判题状态'
for (const [index, [role, code]] of [[null,401],['A',200],['B',404],['admin',200],['A',404],['admin',404]].entries()) {
  const missing = index >= 4
  item(statusGroup, 'DT-0' + (index + 1), (role || '访客') + (missing ? ' 查询不存在的提交' : ' 查询 A 的提交'),
    'GET', missing ? endpoint('judge/status/{{missingSubmitId}}') : statusUri, {
      role, status: code, checks: code === 200 ? [`pm.expect(data.submitId).to.eql(${get('submitId')});`] : [],
    })
}
for (const [id, state, variableName] of [['ST-05', 'PENDING', 'pendingSubmitId'], ['ST-06', 'JUDGING', 'judgingSubmitId']]) {
  item(statusGroup, id, '受控状态 ' + state, 'GET', endpoint('judge/status/' + variable(variableName)), {
    role: 'A', guard: `pm.environment.get("${variableName}")`,
    checks: [expect('data.status', state), expect('data.judgeInfo', null)],
  })
}
item(statusGroup, 'ST-07', '查询 ACCEPTED 终态', 'GET', statusUri, {
  role: 'A', poll: true, checks: [expect('data.status', 'ACCEPTED'), 'pm.expect(data.judgeInfo.passedCount).to.eql(data.judgeInfo.totalCount);'],
})
item(statusGroup, 'SC-01', '发布后查询到相同提交的终态', 'GET', statusUri, {
  role: 'A', checks: [expect('data.status', 'ACCEPTED'), `pm.expect(data.submitId).to.eql(${get('submitId')});`],
})
item(statusGroup, 'EG-04', '首次响应丢失后保留原键重试', 'POST', submitUri, {
  role: 'A', status: 202, ...submitBody(),
  headers: { 'Idempotency-Key': '{{lostResponseKey}}' },
  guard: 'pm.environment.get("lostResponseKey") && pm.environment.get("lostResponseSubmitId")',
  checks: ['pm.expect(data.submitId).to.eql(pm.environment.get("lostResponseSubmitId"));'],
})

const offlineGroup = '05 下架、重放、历史和会话'
item(offlineGroup, 'ST-03', '下架已发布题目', 'POST', endpoint('question/' + questionId + '/offline'), {
  role: 'admin', ...offlineBody('publicationVersion'), guard: phase('published'),
  checks: [expect('data.publicationStatus', 'OFFLINE'), ...metadata, save('questionPhase', '"offline"')],
})
item(offlineGroup, 'CE-02', '下架后新键拒绝', 'POST', submitUri, {
  role: 'A', status: 404, ...submitBody(), guard: phase('offline'), headers: { 'Idempotency-Key': '{{$guid}}' },
})
item(offlineGroup, 'CE-03', '下架后原键同载荷重放', 'POST', submitUri, {
  role: 'A', status: 202, ...submitBody(), guard: phase('offline') + ' && ' + get('submitId'),
  headers: { 'Idempotency-Key': '{{originalKey}}' },
  checks: [`pm.expect(data.submitId).to.eql(${get('submitId')});`],
})
item(offlineGroup, 'CE-04', '下架后原键异载荷冲突', 'POST', submitUri, {
  role: 'A', status: 409, ...submitBody(normalCode + ' // different payload'),
  guard: phase('offline') + ' && ' + get('submitId'),
  headers: { 'Idempotency-Key': '{{originalKey}}' }, checks: [expect('data.reasonCode', 'IDEMPOTENCY_KEY_REUSED')],
})
item(offlineGroup, null, '确认下架题面不可见', 'GET', endpoint('question/' + questionId), { role: 'A', status: 404, guard: phase('offline') })
item(offlineGroup, 'SC-02', '下架后历史仍可查', 'GET', endpoint('judge/detail/{{submitId}}'), {
  role: 'A', checks: [`pm.expect(data.submitId).to.eql(${get('submitId')});`, expect('data.status', 'ACCEPTED')],
})
item(offlineGroup, 'ST-04', '使用最新版本重新发布', 'POST', publication, {
  role: 'admin', ...publicationBody, guard: phase('offline'),
  checks: [expect('data.publicationStatus', 'PUBLISHED'), ...metadata, save('questionPhase', '"published"')],
})
item(offlineGroup, null, 'A 重新登录', 'POST', loginUri, {
  ...account('A'), setup: [save('previousTokenA', get('tokenA'))],
  checks: [save('tokenA', 'data.token')],
})
item(offlineGroup, null, '旧会话应失效', 'GET', endpoint('user/current'), {
  status: 401, headers: { Authorization: 'Bearer {{previousTokenA}}' },
  checks: [save('oldSessionRejected', 'true')],
})
item(offlineGroup, 'SC-03', '新会话仍可读取当前用户', 'GET', endpoint('user/current'), {
  role: 'A', checks: [`pm.expect(data.id).to.eql(${get('userIdA')});`, expect(get('oldSessionRejected'), 'true')],
})

const orthogonalGroup = '06 正交 L9 题库筛选'
for (const difficulty of [0, 1, 2]) {
  item(orthogonalGroup, null, '创建 L9 题目 难度 ' + difficulty, 'POST', endpoint('question'), {
    role: 'admin', status: 201, ...question(difficulty, 'oa'), setup: resetQuestion,
    checks: [...metadata, save('questionPhase', '"draft"')],
  })
  item(orthogonalGroup, null, '保存 L9 用例 难度 ' + difficulty, 'PUT', questionDraft + '/cases', {
    role: 'admin', ...draftBody, guard: phase('draft'),
    checks: [expect('data.caseCount', 1), save('draftVersion', 'data.draftVersion'), save('questionPhase', '"ready"')],
  })
  item(orthogonalGroup, null, '发布 L9 题目 难度 ' + difficulty, 'POST', publication, {
    role: 'admin', ...publicationBody, guard: phase('ready'),
    checks: [expect('data.publicationStatus', 'PUBLISHED'), save('oaId' + difficulty, 'data.questionId'),
             save('oaPub' + difficulty, 'data.publicationVersion')],
  })
}
const levels = [[0,0,0],[0,1,1],[0,2,2],[1,0,1],[1,1,2],[1,2,0],[2,0,2],[2,1,0],[2,2,1]]
for (const [index, [title, tag, difficulty]] of levels.entries()) {
  const params = [`difficulty=${difficulty}`, 'pageSize=100']
  if (title) params.push('title=' + (title === 1 ? titlePrefix + '-oa-{{runId}}' : titlePrefix + '-absent-{{runId}}'))
  if (tag) params.push('tag=' + (tag === 1 ? prefix + '-oa-{{runId}}' : prefix + '-absent-{{runId}}'))
  const checks = title === 2 || tag === 2 ? [expect('data.records', [])] : [
    `pm.expect(data.records.map((row) => row.id)).to.include(${get('oaId' + difficulty)});`,
    `pm.expect(data.records.every((row) => row.difficulty === ${difficulty})).to.eql(true);`,
    ...(title ? [`pm.expect(data.records.every((row) => row.title.includes("${titlePrefix}-oa-" + ${get('runId')}))).to.eql(true);`] : []),
    ...(tag ? [`pm.expect(data.records.every((row) => row.tags.includes("${prefix}-oa-" + ${get('runId')}))).to.eql(true);`] : []),
  ]
  item(orthogonalGroup, 'OA-0' + (index + 1), 'L9 ' + [title, tag, difficulty].join('/'), 'GET',
    questionList + '?' + params.join('&'), { role: 'A', checks, guard: [0, 1, 2].map((i) => get('oaId' + i)).join(' && ') })
}

const cleanup = '07 下架本轮测试题'
for (const difficulty of [0, 1, 2]) {
  item(cleanup, null, '下架 L9 题目 难度 ' + difficulty, 'POST', endpoint('question/{{oaId' + difficulty + '}}/offline'), {
    role: 'admin', ...offlineBody('oaPub' + difficulty),
    guard: get('oaId' + difficulty) + ' && ' + get('oaPub' + difficulty),
    checks: [expect('data.publicationStatus', 'OFFLINE')],
  })
}
item(cleanup, null, '下架主线测试题', 'POST', endpoint('question/{{primaryId}}/offline'), {
  role: 'admin', ...offlineBody('primaryPub'),
  guard: get('primaryId') + ' && ' + get('primaryPub'),
  checks: [expect('data.publicationStatus', 'OFFLINE')],
})
const republish = groups.get(offlineGroup).find((entry) => entry.name.startsWith('ST-04 '))
republish.event.find((e) => e.listen === 'test').script.exec.splice(-1, 0,
  '  ' + save('primaryId', 'data.questionId'), '  ' + save('primaryPub', 'data.publicationVersion'))

if (reportCoverage) {
  const ids = [...groups.values()].flat().map((entry) => entry.name.split(' ')[0])
    .filter((id) => !id.startsWith('SETUP-'))
  item('08 检查本轮覆盖', null, '检查专项覆盖 · 仅读', 'GET', endpoint('user/current'), { status: 401 })
  const [summary] = groups.get('08 检查本轮覆盖')
  summary.event.find((e) => e.listen === 'test').script.exec.push(
    `const ids = ${JSON.stringify(ids)};`,
    `const controlled = ${JSON.stringify([...controlledCases])};`,
    'const incomplete = ids.filter((id) => pm.collectionVariables.get("qaPassed-" + id) !== "1");',
    'const required = incomplete.filter((id) => !controlled.includes(id));',
    'const admin = pm.collectionVariables.get("qaAdminState") || "未执行";',
    'const title = "覆盖检查：专项通过 " + (ids.length - incomplete.length) + "/" + ids.length',
    '  + "，必测未通过 " + required.length + "，受控用例未通过 " + (incomplete.length - required.length)',
    '  + "，SETUP-05 " + admin;',
    'console.log(title, "未通过用例：" + incomplete.join(", "));',
    'pm.test(title, () => {',
    '  pm.expect(required, "必测用例需要通过").to.eql([]);',
    '});',
  )
}

fs.mkdirSync(dir, { recursive: true })
const collection = new Collection({ info: {
  name: variant ? `OJ 接口自动化测试 V${release} · 独立数据集` : 'OJ v1.9.0 八种设计方法自动化测试',
  ...(variant && { _postman_id: variant.collectionId, version: release + '.0' }),
  schema,
},
  item: Array.from(groups, ([name, items]) => ({ name, item: items })),
})
fs.writeFileSync(specPath, JSON.stringify(collection.toJSON(), null, 2) + '\n')
const environment = {
  name: variant ? `OJ 接口自动化 V${release} · 独立测试环境` : 'OJ 扩展测试环境',
  ...(variant && { id: variant.environmentId }),
  values: Object.entries({ baseUrl, accountAdmin: '', passwordAdmin: '', runnerMode: 'real', disabledLanguage: '',
    missingSubmitId: '9223372036854775807', pendingSubmitId: '', judgingSubmitId: '',
    lostResponseKey: '', lostResponseSubmitId: '' })
    .map(([key,value]) => ({ key, value, enabled: true, type: key === 'passwordAdmin' ? 'secret' : 'default' })),
  _postman_variable_scope: 'environment',
}
fs.writeFileSync(path.join(dir, fileStem + '.postman_environment.json'), JSON.stringify(environment,null,2)+'\n')
