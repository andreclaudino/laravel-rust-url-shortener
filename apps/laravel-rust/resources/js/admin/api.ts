export interface Link {
    id: number;
    code: string;
    target_url: string;
    title: string | null;
    is_active: boolean;
    created_at: string;
    updated_at: string;
}

export interface Meta {
    current_page: number;
    per_page: number;
    last_page: number;
    total: number;
}

export interface LinksPage {
    data: Link[];
    meta: Meta;
}

export interface Stats {
    totals: {
        links: number;
        active_links: number;
        clicks: number;
        clicks_today: number;
    };
    clicks_per_day: { day: string; clicks: number }[];
    top_links: { id: number; code: string; target_url: string; clicks: number }[];
    top_referrers: { referrer: string; clicks: number }[];
}

export interface Settings {
    id: number;
    site_title: string;
    redirect_status: number;
    analytics_retention_days: number;
}

const TOKEN_KEY = 'linkshort_admin_token';

export class ApiError extends Error {
    status: number;
    errors: Record<string, string[]>;

    constructor(status: number, message: string, errors: Record<string, string[]> = {}) {
        super(message);
        this.status = status;
        this.errors = errors;
    }
}

export function getToken(): string | null {
    try {
        return window.localStorage.getItem(TOKEN_KEY);
    } catch {
        return null;
    }
}

export function setToken(token: string | null): void {
    try {
        if (token) {
            window.localStorage.setItem(TOKEN_KEY, token);
        } else {
            window.localStorage.removeItem(TOKEN_KEY);
        }
    } catch {
        // Storage can be unavailable in private modes; the session token still works in memory.
    }
}

export async function api<T>(token: string, path: string, init: RequestInit = {}): Promise<T> {
    const headers = new Headers(init.headers);
    headers.set('Accept', 'application/json');
    headers.set('X-Admin-Token', token || getToken() || '');

    if (init.body && !headers.has('Content-Type')) {
        headers.set('Content-Type', 'application/json');
    }

    const response = await fetch(`/api/admin${path}`, { ...init, headers });

    if (response.status === 204) {
        return undefined as T;
    }

    const payload = (await response.json().catch(() => ({}))) as {
        message?: string;
        errors?: Record<string, string[]>;
    };

    if (!response.ok) {
        if (response.status === 401) {
            setToken(null);
        }
        throw new ApiError(response.status, payload.message ?? `Request failed (${response.status})`, payload.errors ?? {});
    }

    return payload as T;
}

export function formatNumber(value: number): string {
    return new Intl.NumberFormat('en-US').format(value);
}

export function formatDate(value: string): string {
    return new Date(value).toLocaleString('en-US', {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
    });
}
