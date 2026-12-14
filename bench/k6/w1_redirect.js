import http from 'k6/http';
import { Counter } from 'k6/metrics';
import { BASE_URL, summaryJson } from './common.js';

const bad = new Counter('bad_responses');
const CODES = Number(__ENV.CODES || 19);
const REFERRERS = [
    'https://news.ycombinator.com/',
    'https://github.com/',
    'https://www.google.com/',
    'https://www.reddit.com/r/rust/',
];

export const options = {
    scenarios: {
        load: {
            executor: 'constant-vus',
            vus: Number(__ENV.VUS || 50),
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
    // 1..CODES are active seeded links (seed00001..seed00019; every 20th seed link is disabled).
    const n = 1 + (__ITER % CODES);
    const code = 'seed' + String(n).padStart(5, '0');

    const res = http.get(`${BASE_URL}/${code}`, {
        redirects: 0,
        headers: { Referer: REFERRERS[__ITER % REFERRERS.length] },
    });

    if (res.status !== 302) {
        bad.add(1);
    }
}

export function handleSummary(data) {
    return { stdout: summaryJson(data, { workload: 'redirect-hot' }) + '\n' };
}
