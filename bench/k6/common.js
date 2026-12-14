export const BASE_URL = __ENV.BASE_URL;
export const TOKEN = __ENV.TOKEN || 'dev-admin-token';

export function adminParams(extra = {}) {
    return {
        headers: {
            'X-Admin-Token': TOKEN,
            Accept: 'application/json',
            'Content-Type': 'application/json',
        },
        ...extra,
    };
}

export function summaryJson(data, extra = {}) {
    const m = data.metrics;
    const dur = (m.http_req_duration && m.http_req_duration.values) || {};

    return JSON.stringify({
        requests: m.http_reqs ? m.http_reqs.values.count : 0,
        rps: m.http_reqs ? m.http_reqs.values.rate : 0,
        failed_rate: m.http_req_failed ? m.http_req_failed.values.rate : 0,
        p50_ms: dur.med ?? null,
        p95_ms: dur['p(95)'] ?? null,
        p99_ms: dur['p(99)'] ?? null,
        avg_ms: dur.avg ?? null,
        max_ms: dur.max ?? null,
        iterations: m.iterations ? m.iterations.values.count : 0,
        bad_responses: m.bad_responses ? m.bad_responses.values.count : 0,
        vus_max: m.vus_max ? m.vus_max.values.value : null,
        ...extra,
    });
}
