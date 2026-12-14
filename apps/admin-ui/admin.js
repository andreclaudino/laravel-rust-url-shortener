// Shared admin SPA for the PHP and Axum implementations.
// It talks to the same /api/admin/* contract as the Laravel Rust (Inertia + React) admin.
const TOKEN_KEY = 'linkshort_admin_token';
const STACK = window.__STACK_LABEL__ || 'URL shortener';
const root = document.getElementById('root');

const getToken = () => {
    try {
        return window.localStorage.getItem(TOKEN_KEY);
    } catch {
        return null;
    }
};

const setToken = (value) => {
    try {
        if (value) {
            window.localStorage.setItem(TOKEN_KEY, value);
        } else {
            window.localStorage.removeItem(TOKEN_KEY);
        }
    } catch {
        // localStorage can be unavailable; the page simply stays on the token gate.
    }
};

const esc = (value) =>
    String(value ?? '')
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;')
        .replaceAll('"', '&quot;')
        .replaceAll("'", '&#39;');

const num = (value) => new Intl.NumberFormat('en-US').format(Number(value ?? 0));
const fmtDate = (value) =>
    new Date(value).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });

class ApiError extends Error {
    constructor(status, message, errors = {}) {
        super(message || `Request failed (${status})`);
        this.status = status;
        this.errors = errors;
    }
}

async function api(token, path, options = {}) {
    const headers = new Headers(options.headers || {});
    headers.set('Accept', 'application/json');
    headers.set('X-Admin-Token', token || getToken() || '');

    if (options.body && !headers.has('Content-Type')) {
        headers.set('Content-Type', 'application/json');
    }

    const response = await fetch(`/api/admin${path}`, { ...options, headers });

    if (response.status === 204) {
        return undefined;
    }

    const payload = await response.json().catch(() => ({}));

    if (!response.ok) {
        if (response.status === 401) {
            setToken(null);
        }
        throw new ApiError(response.status, payload.message, payload.errors);
    }

    return payload;
}

// ---------- Shared fragments ----------

function tokenGate() {
    return `
        <div class="flex min-h-screen items-center justify-center bg-slate-950 px-6 text-slate-100">
            <form id="token-form" class="w-full max-w-md rounded-2xl border border-amber-400/20 bg-slate-900/80 p-8 shadow-2xl shadow-black/40">
                <p class="text-xs font-semibold tracking-[0.2em] text-amber-400 uppercase">LinkShort Admin</p>
                <h1 class="mt-2 text-2xl font-semibold text-white">Connect your admin token</h1>
                <p class="mt-2 text-sm leading-relaxed text-slate-400">
                    Every admin request to <code class="text-amber-300">/api/admin/*</code> is authenticated with
                    the token configured in <code class="text-amber-300">ADMIN_TOKEN</code>.
                </p>
                <label class="mt-6 block text-xs font-medium tracking-wide text-slate-400 uppercase" for="token">Admin token</label>
                <input id="token" type="password" autocomplete="off" placeholder="Paste ADMIN_TOKEN"
                    class="mt-2 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white outline-none focus:border-amber-400">
                <p id="token-error" class="mt-2 hidden text-sm text-rose-400"></p>
                <button type="submit" class="mt-5 w-full rounded-lg bg-amber-400 px-4 py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-amber-300">Connect</button>
            </form>
        </div>`;
}

function shell(title, current, content) {
    const items = [
        ['dashboard', '/admin', 'Dashboard'],
        ['links', '/admin/links', 'Links'],
        ['settings', '/admin/settings', 'Settings'],
    ];

    return `
        <div class="flex min-h-screen bg-slate-950 text-slate-100">
            <aside class="flex w-60 shrink-0 flex-col border-r border-white/5 bg-slate-900/60 px-4 py-6">
                <div class="px-2">
                    <p class="text-xs font-semibold tracking-[0.2em] text-amber-400 uppercase">LinkShort</p>
                    <p class="mt-1 text-sm text-slate-400">${esc(STACK)}</p>
                </div>
                <nav class="mt-8 flex flex-col gap-1">
                    ${items
                        .map(
                            ([key, href, label]) => `
                        <a href="${href}" data-link
                            class="rounded-lg px-3 py-2 text-sm font-medium transition ${
                                current === key
                                    ? 'bg-amber-400/10 text-amber-300'
                                    : 'text-slate-400 hover:bg-white/5 hover:text-white'
                            }">${label}</a>`,
                        )
                        .join('')}
                </nav>
                <div class="mt-auto rounded-lg border border-white/5 bg-slate-950/60 p-3">
                    <p class="text-xs text-slate-500">Authenticated via</p>
                    <p class="mt-1 font-mono text-xs text-slate-300">X-Admin-Token</p>
                    <button type="button" id="disconnect"
                        class="mt-3 w-full rounded-md border border-slate-700 px-2 py-1.5 text-xs text-slate-300 transition hover:border-rose-400/60 hover:text-rose-300">Disconnect</button>
                </div>
            </aside>
            <main class="min-w-0 flex-1 px-8 py-8">
                <header class="mb-8 flex items-end justify-between gap-4">
                    <div>
                        <h1 class="text-2xl font-semibold text-white">${esc(title)}</h1>
                        <p class="mt-1 text-sm text-slate-400">URL shortener admin · runs on ${esc(STACK)}</p>
                    </div>
                </header>
                <div id="view"></div>
            </main>
        </div>`;
}

function lineChart(points) {
    const width = 760;
    const height = 220;
    const pad = { top: 16, right: 16, bottom: 28, left: 44 };
    const innerW = width - pad.left - pad.right;
    const innerH = height - pad.top - pad.bottom;
    const max = Math.max(1, ...points.map((p) => p.value));
    const stepX = points.length > 1 ? innerW / (points.length - 1) : 0;
    const coords = points.map((p, i) => ({
        x: pad.left + i * stepX,
        y: pad.top + innerH - (p.value / max) * innerH,
    }));
    const line = coords.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
    const area = [
        `${pad.left},${pad.top + innerH}`,
        ...coords.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`),
        `${pad.left + innerW},${pad.top + innerH}`,
    ].join(' ');
    const ticks = [0, 0.5, 1].map((t) => {
        const y = pad.top + innerH - t * innerH;
        return `<line x1="${pad.left}" x2="${width - pad.right}" y1="${y}" y2="${y}" stroke="rgba(148,163,184,0.15)"/>
                <text x="${pad.left - 8}" y="${y + 4}" text-anchor="end" font-size="10" fill="#64748b">${Math.round(max * t)}</text>`;
    });
    const dots = coords
        .map((p) => `<circle cx="${p.x}" cy="${p.y}" r="3" fill="#0f172a" stroke="#fbbf24" stroke-width="2"/>`)
        .join('');
    const labelIndexes = points.length ? [0, Math.floor((points.length - 1) / 2), points.length - 1] : [];
    const labels = labelIndexes
        .map((idx) => {
            const anchor = idx === 0 ? 'start' : idx === points.length - 1 ? 'end' : 'middle';
            return `<text x="${coords[idx].x}" y="${height - 8}" text-anchor="${anchor}" font-size="10" fill="#64748b">${esc(points[idx].label.slice(5))}</text>`;
        })
        .join('');

    return `<svg viewBox="0 0 ${width} ${height}" class="h-auto w-full" role="img" aria-label="Clicks per day">
        ${ticks.join('')}${area ? `<polygon points="${area}" fill="rgba(251,191,36,0.12)"/>` : ''}
        <polyline points="${line}" fill="none" stroke="#fbbf24" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>
        ${dots}${labels}</svg>`;
}

function barList(items, emptyLabel) {
    if (!items.length) {
        return `<p class="py-8 text-center text-sm text-slate-500">${esc(emptyLabel)}</p>`;
    }
    const max = Math.max(1, ...items.map((i) => i.value));
    return `<ul class="flex flex-col gap-3">${items
        .map(
            (item) => `
        <li>
            <div class="mb-1 flex items-baseline justify-between gap-3 text-sm">
                <span class="truncate font-medium text-slate-200" title="${esc(item.label)}">${esc(item.label)}</span>
                <span class="font-mono text-xs text-amber-300">${num(item.value)}</span>
            </div>
            <div class="h-1.5 overflow-hidden rounded-full bg-white/5">
                <div class="h-full rounded-full bg-gradient-to-r from-amber-500 to-amber-300" style="width:${Math.max(4, (item.value / max) * 100)}%"></div>
            </div>
            ${item.sublabel ? `<p class="mt-1 truncate text-xs text-slate-500">${esc(item.sublabel)}</p>` : ''}
        </li>`,
        )
        .join('')}</ul>`;
}

function notice(text, tone = 'emerald') {
    const cls =
        tone === 'emerald'
            ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
            : 'border-rose-500/30 bg-rose-500/10 text-rose-300';
    return `<p class="mb-4 rounded-lg border ${cls} px-4 py-2 text-sm">${esc(text)}</p>`;
}

// ---------- Views ----------

async function dashboardView(view) {
    view.innerHTML = `<p class="text-sm text-slate-500">Loading analytics…</p>`;
    try {
        const stats = await api(getToken(), '/stats/overview');
        const cards = [
            ['Total clicks', num(stats.totals.clicks), 'All recorded click events'],
            ['Clicks today', num(stats.totals.clicks_today), 'Since 00:00 UTC'],
            ['Links', num(stats.totals.links), 'Short links in the database'],
            ['Active links', num(stats.totals.active_links), `${num(stats.totals.links - stats.totals.active_links)} disabled`],
        ];

        view.innerHTML = `
            <div class="flex flex-col gap-6">
                <section class="grid grid-cols-2 gap-4 xl:grid-cols-4">
                    ${cards
                        .map(
                            ([label, value, hint]) => `
                        <div class="rounded-xl border border-white/5 bg-slate-900/70 p-5">
                            <p class="text-xs font-medium tracking-wide text-slate-400 uppercase">${esc(label)}</p>
                            <p class="mt-2 text-3xl font-semibold text-white">${esc(value)}</p>
                            <p class="mt-1 text-xs text-slate-500">${esc(hint)}</p>
                        </div>`,
                        )
                        .join('')}
                </section>
                <section class="rounded-xl border border-white/5 bg-slate-900/70 p-6">
                    <div class="mb-4 flex items-center justify-between">
                        <div>
                            <h2 class="text-base font-semibold text-white">Clicks per day</h2>
                            <p class="text-xs text-slate-500">Last 14 days</p>
                        </div>
                        <span class="rounded-full border border-amber-400/30 px-2.5 py-1 text-xs text-amber-300">click_events</span>
                    </div>
                    ${lineChart(stats.clicks_per_day.map((row) => ({ label: row.day, value: row.clicks })))}
                </section>
                <section class="grid gap-6 xl:grid-cols-2">
                    <div class="rounded-xl border border-white/5 bg-slate-900/70 p-6">
                        <h2 class="mb-4 text-base font-semibold text-white">Top links</h2>
                        ${barList(
                            stats.top_links.map((link) => ({
                                label: `/${link.code}`,
                                sublabel: link.target_url,
                                value: link.clicks,
                            })),
                            'No clicks recorded yet.',
                        )}
                    </div>
                    <div class="rounded-xl border border-white/5 bg-slate-900/70 p-6">
                        <h2 class="mb-4 text-base font-semibold text-white">Top referrers</h2>
                        ${barList(
                            stats.top_referrers.map((row) => ({ label: row.referrer, value: row.clicks })),
                            'No referrers recorded yet.',
                        )}
                    </div>
                </section>
            </div>`;
    } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
            window.location.reload();
            return;
        }
        view.innerHTML = notice(err.message || 'Failed to load stats.', 'rose');
    }
}

const linksState = {
    page: 1,
    query: '',
    result: null,
    notice: null,
    error: null,
    form: { target_url: '', code: '', title: '' },
    formErrors: {},
    editingId: null,
    edit: { target_url: '', title: '' },
    saving: false,
};

async function loadLinks(view, rerender = true) {
    const params = new URLSearchParams({ page: String(linksState.page), per_page: '15' });
    if (linksState.query.trim()) {
        params.set('search', linksState.query.trim());
    }
    try {
        linksState.result = await api(getToken(), `/links?${params.toString()}`);
        linksState.error = null;
    } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
            window.location.reload();
            return;
        }
        linksState.error = err.message || 'Failed to load links.';
    }
    if (rerender) {
        linksView(view, false);
    }
}

function linksView(view, load = true) {
    const { result, form, formErrors, editingId, edit } = linksState;
    const meta = result?.meta;

    view.innerHTML = `
        <div class="flex flex-col gap-6">
            <form id="create-form" class="rounded-xl border border-white/5 bg-slate-900/70 p-6">
                <h2 class="text-base font-semibold text-white">Create a short link</h2>
                <p class="mt-1 text-xs text-slate-500">Same JSON contract and validation rules as the Laravel Rust implementation.</p>
                <div class="mt-4 grid gap-4 lg:grid-cols-[2fr_1fr_1fr_auto]">
                    <label class="flex flex-col gap-1.5 text-xs text-slate-400">Target URL
                        <input name="target_url" value="${esc(form.target_url)}" placeholder="https://example.com/landing"
                            class="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white outline-none focus:border-amber-400">
                        ${(formErrors.target_url || []).map((m) => `<span class="text-rose-400">${esc(m)}</span>`).join('')}
                    </label>
                    <label class="flex flex-col gap-1.5 text-xs text-slate-400">Code (optional)
                        <input name="code" value="${esc(form.code)}" placeholder="auto-generated"
                            class="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white outline-none focus:border-amber-400">
                        ${(formErrors.code || []).map((m) => `<span class="text-rose-400">${esc(m)}</span>`).join('')}
                    </label>
                    <label class="flex flex-col gap-1.5 text-xs text-slate-400">Title (optional)
                        <input name="title" value="${esc(form.title)}" placeholder="Launch page"
                            class="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white outline-none focus:border-amber-400">
                    </label>
                    <button type="submit" ${linksState.saving ? 'disabled' : ''}
                        class="self-end rounded-lg bg-amber-400 px-5 py-2 text-sm font-semibold text-slate-950 transition hover:bg-amber-300 disabled:opacity-50">${linksState.saving ? 'Creating…' : 'Create link'}</button>
                </div>
            </form>

            ${linksState.notice ? notice(linksState.notice) : ''}
            ${linksState.error ? notice(linksState.error, 'rose') : ''}

            <section class="rounded-xl border border-white/5 bg-slate-900/70">
                <div class="flex items-center justify-between gap-4 border-b border-white/5 p-5">
                    <div>
                        <h2 class="text-base font-semibold text-white">All links</h2>
                        <p class="text-xs text-slate-500">${meta ? `${num(meta.total)} links · page ${meta.current_page} of ${meta.last_page}` : 'Loading…'}</p>
                    </div>
                    <form id="search-form" class="flex gap-2">
                        <input name="query" value="${esc(linksState.query)}" placeholder="Search code, URL or title"
                            class="w-64 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm text-white outline-none focus:border-amber-400">
                        <button type="submit" class="rounded-lg border border-slate-700 px-3 py-1.5 text-sm text-slate-300 hover:border-amber-400 hover:text-amber-300">Search</button>
                    </form>
                </div>
                <div class="overflow-x-auto">
                    <table class="w-full text-left text-sm">
                        <thead class="text-xs tracking-wide text-slate-500 uppercase">
                            <tr>
                                <th class="px-5 py-3 font-medium">Code</th>
                                <th class="px-5 py-3 font-medium">Target</th>
                                <th class="px-5 py-3 font-medium">Title</th>
                                <th class="px-5 py-3 font-medium">Status</th>
                                <th class="px-5 py-3 font-medium">Created</th>
                                <th class="px-5 py-3 text-right font-medium">Actions</th>
                            </tr>
                        </thead>
                        <tbody class="divide-y divide-white/5">
                            ${(result?.data || [])
                                .map((link) => {
                                    const editing = editingId === link.id;
                                    return `
                                <tr class="align-top" data-id="${link.id}">
                                    <td class="px-5 py-3 font-mono text-amber-300">/${esc(link.code)}</td>
                                    <td class="max-w-xs px-5 py-3">${
                                        editing
                                            ? `<input name="edit_target_url" value="${esc(edit.target_url)}" class="w-full rounded-md border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-white">`
                                            : `<span class="block truncate text-slate-300" title="${esc(link.target_url)}">${esc(link.target_url)}</span>`
                                    }</td>
                                    <td class="max-w-xs px-5 py-3">${
                                        editing
                                            ? `<input name="edit_title" value="${esc(edit.title)}" class="w-full rounded-md border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-white">`
                                            : `<span class="block truncate text-slate-400">${esc(link.title ?? '—')}</span>`
                                    }</td>
                                    <td class="px-5 py-3"><span class="rounded-full px-2 py-0.5 text-xs ${
                                        link.is_active ? 'bg-emerald-500/10 text-emerald-300' : 'bg-slate-500/20 text-slate-400'
                                    }">${link.is_active ? 'active' : 'disabled'}</span></td>
                                    <td class="px-5 py-3 whitespace-nowrap text-xs text-slate-500">${esc(fmtDate(link.created_at))}</td>
                                    <td class="px-5 py-3">
                                        <div class="flex justify-end gap-2 whitespace-nowrap">
                                            ${
                                                editing
                                                    ? `<button type="button" data-action="save"
                                                            class="rounded-md bg-amber-400 px-2.5 py-1 text-xs font-semibold text-slate-950 hover:bg-amber-300">Save</button>
                                                       <button type="button" data-action="cancel"
                                                            class="rounded-md border border-slate-700 px-2.5 py-1 text-xs text-slate-300">Cancel</button>`
                                                    : `<button type="button" data-action="edit"
                                                            class="rounded-md border border-slate-700 px-2.5 py-1 text-xs text-slate-300 hover:border-amber-400 hover:text-amber-300">Edit</button>
                                                       <button type="button" data-action="toggle"
                                                            class="rounded-md border border-slate-700 px-2.5 py-1 text-xs text-slate-300 hover:border-amber-400 hover:text-amber-300">${link.is_active ? 'Disable' : 'Enable'}</button>
                                                       <button type="button" data-action="delete"
                                                            class="rounded-md border border-slate-700 px-2.5 py-1 text-xs text-slate-300 hover:border-rose-400 hover:text-rose-300">Delete</button>`
                                            }
                                        </div>
                                    </td>
                                </tr>`;
                                })
                                .join('')}
                        </tbody>
                    </table>
                </div>
                ${
                    meta && meta.last_page > 1
                        ? `<div class="flex items-center justify-between border-t border-white/5 px-5 py-3 text-xs text-slate-400">
                            <button type="button" data-page="${meta.current_page - 1}" ${meta.current_page <= 1 ? 'disabled' : ''}
                                class="rounded-md border border-slate-700 px-3 py-1 disabled:opacity-40">Previous</button>
                            <span>Page ${meta.current_page} / ${meta.last_page}</span>
                            <button type="button" data-page="${meta.current_page + 1}" ${meta.current_page >= meta.last_page ? 'disabled' : ''}
                                class="rounded-md border border-slate-700 px-3 py-1 disabled:opacity-40">Next</button>
                        </div>`
                        : ''
                }
            </section>
        </div>`;

    const createForm = view.querySelector('#create-form');
    createForm?.addEventListener('submit', async (event) => {
        event.preventDefault();
        const data = new FormData(createForm);
        const body = { target_url: String(data.get('target_url') || '').trim() };
        const code = String(data.get('code') || '').trim();
        const title = String(data.get('title') || '').trim();
        if (code) body.code = code;
        if (title) body.title = title;

        linksState.saving = true;
        linksState.formErrors = {};
        linksView(view, false);
        try {
            const created = await api(getToken(), '/links', { method: 'POST', body: JSON.stringify(body) });
            linksState.notice = `Created /${created.data.code}`;
            linksState.form = { target_url: '', code: '', title: '' };
            linksState.page = 1;
            linksState.error = null;
            await loadLinks(view);
        } catch (err) {
            if (err instanceof ApiError && err.status === 401) return window.location.reload();
            linksState.saving = false;
            linksState.form = { target_url: body.target_url, code, title };
            linksState.formErrors = err.errors || {};
            linksState.error = err.message || 'Failed to create link.';
            linksView(view);
        }
    });
    createForm?.querySelectorAll('input').forEach((input) => {
        input.addEventListener('input', () => {
            linksState.form[input.name] = input.value;
        });
    });

    const searchForm = view.querySelector('#search-form');
    searchForm?.addEventListener('submit', (event) => {
        event.preventDefault();
        linksState.query = String(new FormData(searchForm).get('query') || '');
        linksState.page = 1;
        loadLinks(view);
    });

    view.querySelectorAll('[data-page]').forEach((btn) => {
        btn.addEventListener('click', () => {
            linksState.page = Number(btn.dataset.page);
            loadLinks(view);
        });
    });

    view.querySelectorAll('tbody tr').forEach((row) => {
        const id = Number(row.dataset.id);
        const link = result?.data.find((item) => item.id === id);
        if (!link) return;

        const editInputs = row.querySelectorAll('input');
        if (editInputs.length === 2) {
            editInputs[0].addEventListener('input', (e) => (linksState.edit.target_url = e.target.value));
            editInputs[1].addEventListener('input', (e) => (linksState.edit.title = e.target.value));
        }

        row.querySelectorAll('[data-action]').forEach((btn) => {
            btn.addEventListener('click', async () => {
                const action = btn.dataset.action;
                try {
                    if (action === 'edit') {
                        linksState.editingId = link.id;
                        linksState.edit = { target_url: link.target_url, title: link.title || '' };
                        linksView(view, false);
                    } else if (action === 'cancel') {
                        linksState.editingId = null;
                        linksView(view, false);
                    } else if (action === 'save') {
                        linksState.error = null;
                        await api(getToken(), `/links/${link.id}`, {
                            method: 'PUT',
                            body: JSON.stringify({
                                target_url: linksState.edit.target_url.trim(),
                                title: linksState.edit.title.trim(),
                            }),
                        });
                        linksState.editingId = null;
                        linksState.notice = `Updated /${link.code}`;
                        await loadLinks(view);
                    } else if (action === 'toggle') {
                        linksState.error = null;
                        await api(getToken(), `/links/${link.id}`, {
                            method: 'PUT',
                            body: JSON.stringify({ is_active: !link.is_active }),
                        });
                        linksState.notice = null;
                        await loadLinks(view);
                    } else if (action === 'delete') {
                        linksState.error = null;
                        await api(getToken(), `/links/${link.id}`, { method: 'DELETE' });
                        linksState.notice = `Deleted /${link.code}`;
                        await loadLinks(view);
                    }
                } catch (err) {
                    if (err instanceof ApiError && err.status === 401) return window.location.reload();
                    linksState.error = err.message || 'Request failed.';
                    linksView(view, false);
                }
            });
        });
    });

    if (load) {
        loadLinks(view);
    }
}

async function settingsView(view) {
    view.innerHTML = `<p class="text-sm text-slate-500">Loading settings…</p>`;
    let form;
    try {
        const { data } = await api(getToken(), '/settings');
        form = {
            site_title: data.site_title,
            redirect_status: data.redirect_status,
            analytics_retention_days: data.analytics_retention_days,
        };
    } catch (err) {
        if (err instanceof ApiError && err.status === 401) return window.location.reload();
        view.innerHTML = notice(err.message || 'Failed to load settings.', 'rose');
        return;
    }

    view.innerHTML = `
        <div class="max-w-2xl">
            <div id="settings-feedback"></div>
            <form id="settings-form" class="flex flex-col gap-5 rounded-xl border border-white/5 bg-slate-900/70 p-6">
                <div>
                    <h2 class="text-base font-semibold text-white">Public page & redirects</h2>
                    <p class="mt-1 text-xs text-slate-500">Stored in PostgreSQL, validated by the framework, cached in Redis for the redirect hot path.</p>
                </div>
                <label class="flex flex-col gap-1.5 text-xs text-slate-400">Site title
                    <input name="site_title" value="${esc(form.site_title)}"
                        class="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white outline-none focus:border-amber-400">
                </label>
                <label class="flex flex-col gap-1.5 text-xs text-slate-400">Redirect status
                    <select name="redirect_status" class="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white outline-none focus:border-amber-400">
                        <option value="302" ${form.redirect_status === 302 ? 'selected' : ''}>302 Found (temporary)</option>
                        <option value="301" ${form.redirect_status === 301 ? 'selected' : ''}>301 Moved Permanently (cached by browsers)</option>
                    </select>
                </label>
                <label class="flex flex-col gap-1.5 text-xs text-slate-400">Analytics retention (days)
                    <input name="analytics_retention_days" type="number" min="1" max="3650" value="${esc(form.analytics_retention_days)}"
                        class="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white outline-none focus:border-amber-400">
                </label>
                <div class="flex items-center gap-3">
                    <button type="submit" class="rounded-lg bg-amber-400 px-5 py-2 text-sm font-semibold text-slate-950 transition hover:bg-amber-300">Save settings</button>
                </div>
            </form>
        </div>`;

    const feedback = view.querySelector('#settings-feedback');
    view.querySelector('#settings-form').addEventListener('submit', async (event) => {
        event.preventDefault();
        const data = new FormData(event.target);
        const body = {
            site_title: String(data.get('site_title') || ''),
            redirect_status: Number(data.get('redirect_status')),
            analytics_retention_days: Number(data.get('analytics_retention_days')),
        };
        feedback.innerHTML = '';
        try {
            await api(getToken(), '/settings', { method: 'PUT', body: JSON.stringify(body) });
            feedback.innerHTML = notice('Settings saved. The redirect status cache entry was invalidated.');
        } catch (err) {
            if (err instanceof ApiError && err.status === 401) return window.location.reload();
            const details = Object.values(err.errors || {})
                .flat()
                .join(' ');
            feedback.innerHTML = notice(details || err.message || 'Failed to save settings.', 'rose');
        }
    });
}

// ---------- Router ----------

function currentRoute() {
    if (location.pathname.startsWith('/admin/links')) return { key: 'links', title: 'Links', render: linksView };
    if (location.pathname.startsWith('/admin/settings')) return { key: 'settings', title: 'Settings', render: settingsView };
    return { key: 'dashboard', title: 'Dashboard', render: dashboardView };
}

function mountShell() {
    if (!getToken()) {
        root.innerHTML = tokenGate();
        const form = root.querySelector('#token-form');
        form.addEventListener('submit', (event) => {
            event.preventDefault();
            const value = root.querySelector('#token').value.trim();
            if (!value) {
                const error = root.querySelector('#token-error');
                error.textContent = 'Enter the admin token to continue.';
                error.classList.remove('hidden');
                return;
            }
            setToken(value);
            window.location.reload();
        });
        return false;
    }
    return true;
}

function render() {
    if (!mountShell()) return;
    const route = currentRoute();
    root.innerHTML = shell(route.title, route.key, '');
    root.querySelector('#disconnect')?.addEventListener('click', () => {
        setToken(null);
        window.location.reload();
    });
    root.querySelectorAll('a[data-link]').forEach((anchor) => {
        anchor.addEventListener('click', (event) => {
            event.preventDefault();
            history.pushState({}, '', anchor.getAttribute('href'));
            render();
        });
    });
    route.render(root.querySelector('#view'));
}

window.addEventListener('popstate', render);
render();
