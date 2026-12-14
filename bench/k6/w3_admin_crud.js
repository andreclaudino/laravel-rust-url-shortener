import http from 'k6/http';
import { Counter } from 'k6/metrics';
import { BASE_URL, adminParams, summaryJson } from './common.js';

const bad = new Counter('bad_responses');

export const options = {
    scenarios: {
        load: {
            executor: 'constant-vus',
            vus: Number(__ENV.VUS || 15),
            duration: __ENV.DURATION || '60s',
            gracefulStop: '10s',
        },
    },
    summaryTrendStats: ['avg', 'min', 'med', 'p(90)', 'p(95)', 'p(99)', 'max'],
    thresholds: {
        http_req_failed: ['rate<0.05'],
    },
    discardResponseBodies: true,
};

// Each iteration: list + create + update + delete (4 requests) on the admin API.
export default function () {
    const suffix = `${__VU}x${__ITER}x${Math.floor(Math.random() * 1e9)}`.replace(/[^0-9a-z]/gi, '');
    const code = `k6${suffix}`.toLowerCase().slice(0, 40);

    let res = http.get(`${BASE_URL}/api/admin/links?page=${1 + (__ITER % 30)}&per_page=20`, adminParams());
    if (res.status !== 200) {
        bad.add(1);
    }

    res = http.post(
        `${BASE_URL}/api/admin/links`,
        JSON.stringify({
            target_url: `https://example.com/bench/${code}`,
            code,
            title: 'k6 bench link',
        }),
        adminParams(),
    );

    if (res.status !== 201) {
        bad.add(1);
        return;
    }

    const id = res.json('data.id');

    res = http.put(
        `${BASE_URL}/api/admin/links/${id}`,
        JSON.stringify({ title: 'k6 updated', is_active: false }),
        adminParams(),
    );
    if (res.status !== 200) {
        bad.add(1);
    }

    res = http.del(`${BASE_URL}/api/admin/links/${id}`, null, adminParams());
    if (res.status !== 204) {
        bad.add(1);
    }
}

export function handleSummary(data) {
    return { stdout: summaryJson(data, { workload: 'admin-crud' }) + '\n' };
}
