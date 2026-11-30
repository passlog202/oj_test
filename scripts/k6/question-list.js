import http from 'k6/http';
import { check } from 'k6';

const baseUrl = __ENV.OJ_BASE_URL || 'http://127.0.0.1:8100';
const token = __ENV.OJ_TOKEN;

if (!token) {
  throw new Error('Set OJ_TOKEN to a test account bearer token.');
}

export const options = {
  scenarios: {
    questionList: {
      executor: 'constant-arrival-rate',
      rate: Number(__ENV.OJ_RATE || 5),
      timeUnit: '1s',
      duration: __ENV.OJ_DURATION || '20s',
      preAllocatedVUs: 5,
    },
  },
  summaryTrendStats: ['avg', 'med', 'p(95)', 'p(99)', 'max'],
  thresholds: {
    checks: ['rate==1'],
    http_req_failed: ['rate==0'],
    dropped_iterations: ['count==0'],
  },
};

export default function () {
  const response = http.get(`${baseUrl}/api/question/list`, {
    headers: {
      Accept: 'application/json',
      Authorization: `Bearer ${token}`,
    },
    timeout: '5s',
  });

  check(response, {
    'returns HTTP 200': (result) => result.status === 200,
    'returns a successful question list': (result) =>
      result.status === 200 &&
      result.json('code') === 0 &&
      Array.isArray(result.json('data.records')),
  });
}
