import http from 'k6/http';
import { Counter } from 'k6/metrics';
import { BASE_URL, adminParams, summaryJson } from './common.js';

const bad = new Counter('bad_responses');

export const options = {
    scenarios: {
        load: {
            executor: 'constant-vus',
            vus: Number(__ENV.VUS || 30),
            duration: __ENV.DURATION || '60s',
            gracefulStop: '5s',
        },
    },
    summaryTrendStats: ['avg', 'min', 'med', 'p(90)', 'p(95)', 'p(99)', 'max'],
    thresholds: {
        http_req_failed: ['rate<0.05'],
    },
    discardResponseBodies: true,
};

export default function () {
    const page = 1 + (__ITER % 50);
    const roll = Math.random();
    let query = `?page=${page}&per_page=20`;

    if (roll < 0.5) {
        query += '&search=seed0';
    } else if (roll < 0.7) {
        query += '&search=target%2F123';
    }

    const res = http.get(`${BASE_URL}/api/admin/links${query}`, adminParams());

    if (res.status !== 200) {
        bad.add(1);
    }
}

export function handleSummary(data) {
    return { stdout: summaryJson(data, { workload: 'admin-list' }) + '\n' };
}
