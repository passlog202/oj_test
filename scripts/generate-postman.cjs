const fs = require('node:fs')
const path = require('node:path')
const converter = require('openapi-to-postmanv2')
const { Collection } = require('postman-collection')
const { credentialsSetup } = require('./postman-credentials.cjs')

const [specPath, outDir, baseUrl] = process.argv.slice(2)
if (!specPath || !outDir || !baseUrl) {
  throw new Error('Usage: node scripts/generate-postman.cjs OPENAPI_JSON OUTPUT_DIRECTORY BASE_URL')
}
const spec = JSON.parse(fs.readFileSync(specPath, 'utf8'))
const schema = 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json'
const fields = {
  title: 'Postman QA {{runId}}',
  content: '读取两个整数并输出它们的和。',
  tags: ['qa-postman'],
  difficulty: 0,
}
const submit = {
  questionId: '{{questionId}}',
  language: '{{language}}',
  code: 'public class Main { public static void main(String[] args) { var in = new java.util.Scanner(System.in); System.out.println(in.nextInt() + in.nextInt()); } }',
}
const draft = '"expectedDraftVersion":{{draftVersion}}'
const publication = '"expectedPublicationVersion":{{publicationVersion}}'
const credentials = (role) => ({ credentialRole: role })
const remember = (key, value) => `pm.collectionVariables.set("${key}", String(${value}));`
const saveVersions = [remember('draftVersion', 'data.draftVersion'), remember('publicationVersion', 'data.publicationVersion')]
const sourceCases = [
  {
    name: '01 账号与会话',
    cases: [
      ['API-U01 注册 A', 'POST', '/api/user/register', null, 200, credentials('A')],
      ['API-U01 注册 B', 'POST', '/api/user/register', null, 200, credentials('B')],
      ['API-U01 重复注册', 'POST', '/api/user/register', null, 409, credentials('A'), [], 'ACCOUNT_EXISTS'],
      ...['A', 'B', 'Admin'].map((role) => [
        'API-U02 登录 ' + role, 'POST', '/api/user/login', null, 200, credentials(role),
        [`pm.expect(data.token).to.be.a("string").and.not.empty;`,
          ...(role === 'Admin' ? ['pm.expect(data.user.userRole).to.eql("admin");'] : []),
          `pm.environment.set("token${role}", data.token);`],
      ]),
      ['API-U03 当前用户', 'GET', '/api/user/current', 'A', 200, null, [`pm.expect(data.id).to.be.a("string");`, remember('userIdA', 'data.id')]],
      ['API-U03 未登录', 'GET', '/api/user/current', null, 401],
      ['API-U04 公开资料', 'GET', '/api/user/{id}', 'B', 200, null, [`pm.expect(data.id).to.eql(pm.collectionVariables.get("userIdA"));`, `pm.expect(data).not.to.have.property("userAccount");`], null, 'userIdA'],
      ['API-U05 修改昵称', 'PUT', '/api/user/profile', 'A', 200, { userName: 'Postman QA' }, [`pm.expect(data.userName).to.eql("Postman QA");`]],
      ['API-U06 用户列表', 'GET', '/api/user/list', 'Admin', 200, null, [`pm.expect(data.records).to.be.an("array");`], null, null, 'current=1&pageSize=20'],
      ['API-U06 普通用户无权限', 'GET', '/api/user/list', 'A', 403],
    ],
  },
  {
    name: '02 题目草稿与发布',
    cases: [
      ['API-Q01 创建草稿', 'POST', '/api/question', 'Admin', 201, fields, [
        `pm.expect(pm.response.headers.get("Location")).to.eql("/api/question/admin/" + data.questionId + "/draft");`,
        remember('questionId', 'data.questionId'), ...saveVersions,
      ]],
      ['API-Q02 管理员题目列表', 'GET', '/api/question/admin/list', 'Admin', 200, null, [`pm.expect(data.records).to.be.an("array");`]],
      ['API-Q03 读取草稿', 'GET', '/api/question/admin/{id}/draft', 'Admin', 200, null, saveVersions, null, 'questionId', 'includeCases=true'],
      ['API-Q08 发布前不可见', 'GET', '/api/question/{id}', 'A', 404, null, [], null, 'questionId'],
      ['API-Q04 更新草稿', 'PUT', '/api/question/{id}/draft', 'Admin', 200, '{' + draft + ',' + JSON.stringify(fields).slice(1), [remember('draftVersion', 'data.draftVersion')], null, 'questionId'],
      ['API-Q05 保存用例', 'PUT', '/api/question/{id}/draft/cases', 'Admin', 200,
        '{' + draft + ',"timeLimitMs":1000,"memoryLimitKiB":65536,"cases":[{"input":"1 2\\n","expectedOutput":"3"}]}',
        [`pm.expect(data.caseCount).to.eql(1);`, remember('draftVersion', 'data.draftVersion')], null, 'questionId'],
      ['API-Q06 发布题目', 'POST', '/api/question/{id}/publish', 'Admin', 200, '{' + draft + ',' + publication + '}',
        [`pm.expect(data.publicationStatus).to.eql("PUBLISHED");`, ...saveVersions], null, 'questionId'],
      ['API-Q07 公开题库', 'GET', '/api/question/list', 'A', 200, null, [`pm.expect(data.records).to.be.an("array");`], null, null, 'tag=qa-postman&current=1&pageSize=20'],
      ['API-Q08 发布后详情', 'GET', '/api/question/{id}', 'A', 200, null, [`pm.expect(data.title).to.be.a("string");`, `pm.expect(data).not.to.have.property("cases");`], null, 'questionId'],
    ],
  },
  {
    name: '03 提交与权限',
    cases: [
      ['API-J01 语言目录', 'GET', '/api/judge/languages', 'A', 200, null, [
        `pm.expect(data.map((entry) => entry.code)).to.include(pm.environment.get("language") || "java");`,
      ]],
      ['API-J02 首次受理', 'POST', '/api/judge/submit', 'A', 202, submit, [
        `pm.expect(data.submitId).to.be.a("string");`,
        `pm.expect(pm.response.headers.get("Location")).to.eql("/api/judge/status/" + data.submitId);`,
        remember('submitId', 'data.submitId'),
      ], null, null, null, 'new'],
      ['API-J02 原键重放', 'POST', '/api/judge/submit', 'A', 202, submit, [
        `pm.expect(data.submitId).to.eql(pm.collectionVariables.get("submitId"));`,
      ], null, null, null, 'replay'],
      ['API-J02 同键修改源码', 'POST', '/api/judge/submit', 'A', 409, { ...submit, code: submit.code + ' // changed' }, [], 'IDEMPOTENCY_KEY_REUSED', null, null, 'replay'],
      ['API-J02 空白源码', 'POST', '/api/judge/submit', 'A', 400, { ...submit, code: ' ' }, [], null, null, null, 'fresh'],
      ['API-J03 查询状态', 'GET', '/api/judge/status/{id}', 'A', 200, null, [
        `pm.expect(pm.response.headers.get("Cache-Control")).to.eql("no-store");`,
        `pm.expect(data.submitId).to.eql(pm.collectionVariables.get("submitId"));`,
        `if (["PENDING", "JUDGING"].includes(data.status)) pm.expect(data.judgeInfo).to.eql(null);`,
      ], null, 'submitId'],
      ['API-J03 他人不可查询', 'GET', '/api/judge/status/{id}', 'B', 404, null, [], null, 'submitId'],
      ['API-J04 查询详情', 'GET', '/api/judge/detail/{id}', 'A', 200, null, [
        `pm.expect(data.questionId).to.eql(pm.collectionVariables.get("questionId"));`,
        `pm.expect(data.language).to.eql(pm.environment.get("language") || "java");`,
      ], null, 'submitId'],
      ['API-J05 我的提交', 'GET', '/api/judge/list', 'A', 200, null, [
        `pm.expect(data.records.some((record) => record.submitId === pm.collectionVariables.get("submitId"))).to.eql(true);`,
      ], null, null, 'questionId={{questionId}}'],
      ['API-J06 全站提交', 'GET', '/api/judge/list/all', 'Admin', 200, null, [`pm.expect(data.records).to.be.an("array");`], null, null, 'questionId={{questionId}}'],
      ['API-J06 普通用户不可查全站', 'GET', '/api/judge/list/all', 'A', 403],
    ],
  },
  {
    name: '04 收尾：下架与退出',
    cases: [
      ['API-Q09 下架本轮题目', 'POST', '/api/question/{id}/offline', 'Admin', 200, '{' + publication + '}',
        [`pm.expect(data.publicationStatus).to.eql("OFFLINE");`], null, 'questionId'],
      ['API-Q08 下架后不可见', 'GET', '/api/question/{id}', 'A', 404, null, [], null, 'questionId'],
      ['API-U07 退出 A', 'POST', '/api/user/logout', 'A', 200],
      ['API-U07 原令牌失效', 'GET', '/api/user/current', 'A', 401],
    ],
  },
]

function addItems(items, operations) {
  for (const folder of sourceCases) {
    items.add({ name: folder.name, item: folder.cases.map((entry) => {
      const [name, method, endpoint, role, code, body, checks = [], reason, id, query, key] = entry
      const source = operations.get(method + ' ' + endpoint)
      if (!source) throw new Error('Missing in converted OpenAPI: ' + method + ' ' + endpoint)
      const suffix = query ? '?' + query : ''
      const url = '{{baseUrl}}' + (id ? endpoint.replace('{id}', '{{' + id + '}}') : endpoint) + suffix
      const header = key ? [{
        key: 'Idempotency-Key', value: key === 'fresh' ? '{{$guid}}' : '{{idempotencyKey}}',
      }] : []
      if (body) header.push({ key: 'Content-Type', value: 'application/json' })
      const credentialRole = body?.credentialRole
      const template = credentialRole
        ? { userAccount: `{{account${credentialRole}}}`, userPassword: `{{password${credentialRole}}}` }
        : body
      const raw = typeof template === 'string' ? template : JSON.stringify(template, null, 2)
      const prerequisites = []
      if (name === 'API-U01 注册 A') {
        for (const variable of ['questionId', 'draftVersion', 'publicationVersion', 'userIdA', 'submitId', 'idempotencyKey']) {
          prerequisites.push(`pm.collectionVariables.unset("${variable}");`)
        }
        prerequisites.push(remember('runId', 'Date.now()'))
      }
      if (key === 'new') prerequisites.push(remember('idempotencyKey', 'pm.variables.replaceIn("{{$guid}}")'))
      if (credentialRole) {
        if (endpoint === '/api/user/login') prerequisites.push(`pm.environment.unset("token${credentialRole}");`)
        prerequisites.push(...credentialsSetup(credentialRole))
      }
      const placeholders = [url, credentialRole ? '' : raw || '', ...header.map((entry) => entry.value)].flatMap((value) =>
        [...value.matchAll(/\{\{([A-Za-z][A-Za-z0-9]*)\}\}/g)].map((match) => match[1]))
      const required = [...new Set([...placeholders, ...(role ? ['token' + role] : [])])]
      prerequisites.push(
        `const missing = ${JSON.stringify(required)}.filter((name) => {`,
        '  const value = pm.variables.get(name);',
        '  return value == null || String(value).trim() === "" || String(value).includes("{{");',
        '});',
        'if (missing.length) { console.log("BLOCKED", "缺少变量: " + missing.join(", ")); pm.execution.skipRequest(); }',
      )
      const event = [{ listen: 'prerequest', script: { type: 'text/javascript', exec: prerequisites } }, {
        listen: 'test',
        script: { type: 'text/javascript', exec: [
          `pm.test("${name}", () => {`,
          `  pm.response.to.have.status(${code});`,
          '  const result = pm.response.json();',
          `  pm.expect(result.code).to.eql(${code < 400 ? 0 : code * 100});`,
          '  const data = result.data;',
          ...checks.map((check) => '  ' + check),
          ...(reason ? [`  pm.expect(data.reasonCode).to.eql("${reason}");`] : []),
          '});',
        ] },
      }]
      return {
        name,
        request: {
          method: source.request.method,
          description: source.request.description,
          auth: role ? { type: 'bearer', bearer: [{ key: 'token', value: '{{token' + role + '}}', type: 'string' }] }
                     : { type: 'noauth' },
          url,
          header,
          ...(body ? { body: { mode: 'raw', raw,
                             options: { raw: { language: 'json' } } } } : {}),
        },
        event,
      }
    }) })
  }
}

function readOperations(converted) {
  const endpoints = Object.keys(spec.paths)
  const operations = new Map()
  function walk(items) {
    for (const item of items) {
      if (item.item) {
        walk(item.item)
        continue
      }
      const url = item.request.url
      const endpoint = '/' + url.path.join('/').replace(/(^|\/):([^/]+)/g, '$1{$2}')
      if (!endpoints.includes(endpoint)) throw new Error('Unexpected converted URL: ' + endpoint)
      operations.set(item.request.method + ' ' + endpoint, item)
    }
  }
  walk(converted.item)
  return operations
}

function write(name, value) {
  fs.mkdirSync(outDir, { recursive: true })
  fs.writeFileSync(path.join(outDir, name), JSON.stringify(value, null, 2) + '\n')
}

converter.convert({ type: 'json', data: spec }, { folderStrategy: 'Tags' }, (error, result) => {
  if (error || !result.result) throw new Error(error?.message || result.reason)
  const operations = readOperations(result.output[0].data)
  const requested = new Set(sourceCases.flatMap((group) => group.cases.map((row) => row[1] + ' ' + row[2])))
  if (operations.size !== requested.size || [...operations.keys()].some((key) => !requested.has(key))) {
    throw new Error('Custom cases must cover every converted operation')
  }

  const collection = new Collection({ info: { name: 'OJ v1.9.0 接口测试', schema }, item: [] })
  addItems(collection.items, operations)
  write('oj.postman_collection.json', collection.toJSON())
  const values = { baseUrl, language: 'java', accountA: '', accountB: '', accountAdmin: '',
                   passwordA: '', passwordB: '', passwordAdmin: '', tokenA: '', tokenB: '', tokenAdmin: '' }
  write('oj-test.postman_environment.json', {
    name: 'OJ v1.9.0 测试环境',
    values: Object.entries(values).map(([key, value]) => ({
      key, value, enabled: true, type: /^(password|token)/.test(key) ? 'secret' : 'default',
    })),
    _postman_variable_scope: 'environment',
  })
})
