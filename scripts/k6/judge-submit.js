import { check, sleep } from 'k6';
import exec from 'k6/execution';
import http from 'k6/http';
import { Trend } from 'k6/metrics';

const baseUrl = __ENV.OJ_BASE_URL || 'http://127.0.0.1:8100';
const token = __ENV.OJ_TOKEN;
const preflight = __ENV.OJ_PREFLIGHT === '1';

if (!token) {
  throw new Error('Set OJ_TOKEN to a test account bearer token.');
}

const echoQuestion = __ENV.OJ_QUESTION_ID;
const answers = echoQuestion ? [[echoQuestion, 'import sys\nsys.stdout.buffer.write(sys.stdin.buffer.read())\n']] : [
  ['1', 'print(input().strip() + "s")\n'],
  ['2', 'n, x, t = map(int, input().split())\nprint(((n + x - 1) // x) * t)\n'],
  ['3', 'print("Yes" if len(input().strip()) % 5 == 0 else "No")\n'],
  ['4', 'a, b, c = map(int, input().split())\nprint("Yes" if a * b > c else "No")\n'],
  ['7', 'for n in range(int(input()), -1, -1):\n    print(n)\n'],
  ['9', '_, target = map(int, input().split())\nprint(sum(max(score - target, 0) for score in map(int, input().split())))\n'],
];

const acceptance = new Trend('submit_acceptance_ms', true);
const acceptedVisible = new Trend('submit_to_accepted_ms', true);

export const options = {
  scenarios: {
    judge: preflight
      ? { executor: 'shared-iterations', vus: 1, iterations: answers.length, maxDuration: '5m' }
      : {
          executor: 'constant-arrival-rate',
          rate: Number(__ENV.OJ_RATE || 1),
          timeUnit: '1s',
          duration: __ENV.OJ_DURATION || '30s',
          preAllocatedVUs: Number(__ENV.OJ_VUS || 12),
          maxVUs: Number(__ENV.OJ_MAX_VUS || 40),
          gracefulStop: '45s',
        },
  },
  summaryTrendStats: ['avg', 'med', 'p(95)', 'p(99)', 'max'],
  thresholds: {
    checks: ['rate==1'],
    http_req_failed: ['rate==0'],
    dropped_iterations: ['count==0'],
  },
};

const headers = { Accept: 'application/json', Authorization: `Bearer ${token}` };
const pollInterval = Number(__ENV.OJ_POLL_SECONDS || 1);

export default function () {
  const [questionId, code] = answers[exec.scenario.iterationInTest % answers.length];
  const startedAt = Date.now();
  const response = http.post(
    `${baseUrl}/api/judge/submit`,
    JSON.stringify({ questionId, language: 'python', code }),
    {
      headers: {
        ...headers,
        'Content-Type': 'application/json',
        'Idempotency-Key': crypto.randomUUID(),
      },
      tags: { name: 'POST /api/judge/submit', questionId },
      timeout: '5s',
    },
  );
  const submitId = response.status === 202 ? response.json('data.submitId') : undefined;
  if (!check(response, { 'submit accepted for judging': (r) => r.status === 202 && r.json('code') === 0 && !!submitId })) {
    console.error(`questionId=${questionId} submit HTTP=${response.status}`);
    return;
  }
  acceptance.add(response.timings.duration, { questionId });

  const deadline = startedAt + Number(__ENV.OJ_VERDICT_TIMEOUT_MS || 40000);
  let status;
  let delay = pollInterval;
  while (Date.now() + delay * 1000 < deadline) {
    sleep(delay);
    const result = http.get(`${baseUrl}/api/judge/status/${submitId}`, {
      headers,
      tags: { name: 'GET /api/judge/status/:submitId', questionId },
      timeout: '5s',
    });
    delay = pollInterval;
    if (result.status === 429 || result.status === 503) {
      delay = Math.max(delay, Number(result.headers['Retry-After']) || 0);
      continue;
    }
    if (result.status !== 200 || result.json('code') !== 0) break;
    status = result.json('data.status');
    if (status !== 'PENDING' && status !== 'JUDGING') break;
  }

  if (check(status, { 'judge verdict is ACCEPTED': (verdict) => verdict === 'ACCEPTED' })) {
    acceptedVisible.add(Date.now() - startedAt, { questionId });
    if (preflight) console.log(`questionId=${questionId} submitId=${submitId} verdict=${status}`);
  } else {
    console.error(`questionId=${questionId} submitId=${submitId} lastStatus=${status || 'unknown'}`);
  }
}
