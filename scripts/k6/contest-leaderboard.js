import { check } from 'k6';
import http from 'k6/http';

const baseUrl = __ENV.OJ_BASE_URL || 'http://127.0.0.1:8100';
const contestId = __ENV.OJ_CONTEST_ID;
const token = __ENV.OJ_TOKEN;
const rate = Number(__ENV.OJ_RATE || 10);

if (!/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(baseUrl) || !/^[1-9]\d*$/.test(contestId || '') || !token) {
  throw new Error('Supply a loopback test URL, seeded contest ID and test account token.');
}

export const options = {
  scenarios: {
    leaderboard: {
      executor: 'constant-arrival-rate',
      rate,
      timeUnit: '1s',
      duration: __ENV.OJ_DURATION || '15s',
      preAllocatedVUs: Number(__ENV.OJ_VUS || 16),
      maxVUs: Number(__ENV.OJ_MAX_VUS || 64),
      gracefulStop: '8s',
    },
  },
  summaryTrendStats: ['avg', 'med', 'p(95)', 'p(99)', 'max'],
  thresholds: {
    checks: ['rate==1'],
    http_req_failed: ['rate==0'],
    dropped_iterations: ['count==0'],
  },
};

export function fixedLeaderboardOptions(vus) {
  return {
    scenarios: {
      leaderboard: {
        executor: 'constant-vus',
        vus,
        duration: __ENV.OJ_DURATION || '15s',
        gracefulStop: '8s',
      },
    },
    summaryTrendStats: options.summaryTrendStats,
    thresholds: {
      checks: options.thresholds.checks,
      http_req_failed: options.thresholds.http_req_failed,
    },
  };
}

export default function () {
  const response = http.get(`${baseUrl}/api/contest/${contestId}/leaderboard?pageSize=20`, {
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
    redirects: 0,
    timeout: '5s',
    tags: { name: 'GET /api/contest/:id/leaderboard' },
  });
  check(response, {
    'public leaderboard matches expected roster': (r) =>
      r.status === 200 && r.json('code') === 0 &&
      Array.isArray(r.json('data.records')) &&
      (!__ENV.OJ_EXPECTED_ROSTER || r.json('data.total') === Number(__ENV.OJ_EXPECTED_ROSTER)),
  });
}
