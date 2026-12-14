import { useCallback, useEffect, useState, type FormEvent } from 'react';

import AdminLayout from '../../admin/AdminLayout';
import { ApiError, api, formatDate, formatNumber, getToken, type Link, type LinksPage } from '../../admin/api';

interface LinkForm {
    target_url: string;
    code: string;
    title: string;
}

const emptyForm: LinkForm = { target_url: '', code: '', title: '' };

export default function Links() {
    const token = getToken() ?? '';
    const [page, setPage] = useState(1);
    const [query, setQuery] = useState('');
    const [result, setResult] = useState<LinksPage | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [notice, setNotice] = useState<string | null>(null);

    const [form, setForm] = useState<LinkForm>(emptyForm);
    const [formErrors, setFormErrors] = useState<Record<string, string[]>>({});
    const [saving, setSaving] = useState(false);

    const [editing, setEditing] = useState<Link | null>(null);
    const [editForm, setEditForm] = useState<LinkForm>(emptyForm);

    const load = useCallback(async () => {
        if (!token) {
            return;
        }

        try {
            const params = new URLSearchParams({ page: String(page), per_page: '15' });

            if (query.trim()) {
                params.set('search', query.trim());
            }

            const data = await api<LinksPage>(token, `/links?${params.toString()}`);
            setResult(data);
            setError(null);
        } catch (err) {
            if (err instanceof ApiError && err.status === 401) {
                window.location.reload();

                return;
            }
            setError(err instanceof Error ? err.message : 'Failed to load links.');
        }
    }, [page, query, token]);

    useEffect(() => {
        void load();
    }, [load]);

    async function createLink(event: FormEvent) {
        event.preventDefault();
        setSaving(true);
        setFormErrors({});

        try {
            const body: Record<string, string> = { target_url: form.target_url.trim() };

            if (form.code.trim()) {
                body.code = form.code.trim();
            }
            if (form.title.trim()) {
                body.title = form.title.trim();
            }

            const created = await api<{ data: Link }>(token, '/links', { method: 'POST', body: JSON.stringify(body) });
            setForm(emptyForm);
            setNotice(`Created /${created.data.code}`);
            setPage(1);
            await load();
        } catch (err) {
            if (err instanceof ApiError && err.status === 401) {
                window.location.reload();

                return;
            }
            if (err instanceof ApiError) {
                setFormErrors(err.errors);
                setError(err.message);
            }
        } finally {
            setSaving(false);
        }
    }

    function startEdit(link: Link) {
        setEditing(link);
        setEditForm({
            target_url: link.target_url,
            code: link.code,
            title: link.title ?? '',
        });
    }

    async function saveEdit() {
        if (!editing) {
            return;
        }

        try {
            await api<{ data: Link }>(token, `/links/${editing.id}`, {
                method: 'PUT',
                body: JSON.stringify({
                    target_url: editForm.target_url.trim(),
                    title: editForm.title.trim(),
                }),
            });
            setEditing(null);
            setNotice(`Updated /${editForm.code}`);
            await load();
        } catch (err) {
            if (err instanceof ApiError && err.status === 401) {
                window.location.reload();

                return;
            }
            setError(err instanceof Error ? err.message : 'Failed to update link.');
        }
    }

    async function toggleActive(link: Link) {
        try {
            await api<{ data: Link }>(token, `/links/${link.id}`, {
                method: 'PUT',
                body: JSON.stringify({ is_active: !link.is_active }),
            });
            await load();
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Failed to update link.');
        }
    }

    async function removeLink(link: Link) {
        try {
            await api<void>(token, `/links/${link.id}`, { method: 'DELETE' });
            setNotice(`Deleted /${link.code}`);
            await load();
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Failed to delete link.');
        }
    }

    const meta = result?.meta;

    return (
        <AdminLayout title="Links" current="links">
            <div className="flex flex-col gap-6">
                <form onSubmit={createLink} className="rounded-xl border border-white/5 bg-slate-900/70 p-6">
                    <h2 className="text-base font-semibold text-white">Create a short link</h2>
                    <p className="mt-1 text-xs text-slate-500">
                        Validation runs on Rust structs before the query touches PostgreSQL.
                    </p>
                    <div className="mt-4 grid gap-4 lg:grid-cols-[2fr_1fr_1fr_auto]">
                        <label className="flex flex-col gap-1.5 text-xs text-slate-400">
                            Target URL
                            <input
                                value={form.target_url}
                                onChange={(event) => setForm({ ...form, target_url: event.target.value })}
                                placeholder="https://example.com/landing"
                                className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white outline-none focus:border-amber-400"
                            />
                            {formErrors.target_url?.map((message) => (
                                <span key={message} className="text-rose-400">
                                    {message}
                                </span>
                            ))}
                        </label>
                        <label className="flex flex-col gap-1.5 text-xs text-slate-400">
                            Code (optional)
                            <input
                                value={form.code}
                                onChange={(event) => setForm({ ...form, code: event.target.value })}
                                placeholder="auto-generated"
                                className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white outline-none focus:border-amber-400"
                            />
                            {formErrors.code?.map((message) => (
                                <span key={message} className="text-rose-400">
                                    {message}
                                </span>
                            ))}
                        </label>
                        <label className="flex flex-col gap-1.5 text-xs text-slate-400">
                            Title (optional)
                            <input
                                value={form.title}
                                onChange={(event) => setForm({ ...form, title: event.target.value })}
                                placeholder="Launch page"
                                className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white outline-none focus:border-amber-400"
                            />
                        </label>
                        <button
                            type="submit"
                            disabled={saving}
                            className="self-end rounded-lg bg-amber-400 px-5 py-2 text-sm font-semibold text-slate-950 transition hover:bg-amber-300 disabled:opacity-50"
                        >
                            {saving ? 'Creating…' : 'Create link'}
                        </button>
                    </div>
                </form>

                {notice && (
                    <p className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-4 py-2 text-sm text-emerald-300">
                        {notice}
                    </p>
                )}
                {error && (
                    <p className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-4 py-2 text-sm text-rose-300">{error}</p>
                )}

                <section className="rounded-xl border border-white/5 bg-slate-900/70">
                    <div className="flex items-center justify-between gap-4 border-b border-white/5 p-5">
                        <div>
                            <h2 className="text-base font-semibold text-white">All links</h2>
                            <p className="text-xs text-slate-500">
                                {meta ? `${formatNumber(meta.total)} links · page ${meta.current_page} of ${meta.last_page}` : 'Loading…'}
                            </p>
                        </div>
                        <form
                            onSubmit={(event) => {
                                event.preventDefault();
                                setPage(1);
                                void load();
                            }}
                            className="flex gap-2"
                        >
                            <input
                                value={query}
                                onChange={(event) => setQuery(event.target.value)}
                                placeholder="Search code, URL or title"
                                className="w-64 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm text-white outline-none focus:border-amber-400"
                            />
                            <button
                                type="submit"
                                className="rounded-lg border border-slate-700 px-3 py-1.5 text-sm text-slate-300 hover:border-amber-400 hover:text-amber-300"
                            >
                                Search
                            </button>
                        </form>
                    </div>

                    <div className="overflow-x-auto">
                        <table className="w-full text-left text-sm">
                            <thead className="text-xs tracking-wide text-slate-500 uppercase">
                                <tr>
                                    <th className="px-5 py-3 font-medium">Code</th>
                                    <th className="px-5 py-3 font-medium">Target</th>
                                    <th className="px-5 py-3 font-medium">Title</th>
                                    <th className="px-5 py-3 font-medium">Status</th>
                                    <th className="px-5 py-3 font-medium">Created</th>
                                    <th className="px-5 py-3 text-right font-medium">Actions</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-white/5">
                                {result?.data.map((link) => (
                                    <tr key={link.id} className="align-top">
                                        <td className="px-5 py-3 font-mono text-amber-300">/{link.code}</td>
                                        <td className="max-w-xs px-5 py-3">
                                            {editing?.id === link.id ? (
                                                <input
                                                    value={editForm.target_url}
                                                    onChange={(event) => setEditForm({ ...editForm, target_url: event.target.value })}
                                                    className="w-full rounded-md border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-white"
                                                />
                                            ) : (
                                                <span className="block truncate text-slate-300" title={link.target_url}>
                                                    {link.target_url}
                                                </span>
                                            )}
                                        </td>
                                        <td className="max-w-xs px-5 py-3">
                                            {editing?.id === link.id ? (
                                                <input
                                                    value={editForm.title}
                                                    onChange={(event) => setEditForm({ ...editForm, title: event.target.value })}
                                                    className="w-full rounded-md border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-white"
                                                />
                                            ) : (
                                                <span className="block truncate text-slate-400">{link.title ?? '—'}</span>
                                            )}
                                        </td>
                                        <td className="px-5 py-3">
                                            <span
                                                className={`rounded-full px-2 py-0.5 text-xs ${
                                                    link.is_active
                                                        ? 'bg-emerald-500/10 text-emerald-300'
                                                        : 'bg-slate-500/20 text-slate-400'
                                                }`}
                                            >
                                                {link.is_active ? 'active' : 'disabled'}
                                            </span>
                                        </td>
                                        <td className="px-5 py-3 whitespace-nowrap text-xs text-slate-500">{formatDate(link.created_at)}</td>
                                        <td className="px-5 py-3">
                                            <div className="flex justify-end gap-2 whitespace-nowrap">
                                                {editing?.id === link.id ? (
                                                    <>
                                                        <button
                                                            type="button"
                                                            onClick={() => void saveEdit()}
                                                            className="rounded-md bg-amber-400 px-2.5 py-1 text-xs font-semibold text-slate-950 hover:bg-amber-300"
                                                        >
                                                            Save
                                                        </button>
                                                        <button
                                                            type="button"
                                                            onClick={() => setEditing(null)}
                                                            className="rounded-md border border-slate-700 px-2.5 py-1 text-xs text-slate-300"
                                                        >
                                                            Cancel
                                                        </button>
                                                    </>
                                                ) : (
                                                    <>
                                                        <button
                                                            type="button"
                                                            onClick={() => startEdit(link)}
                                                            className="rounded-md border border-slate-700 px-2.5 py-1 text-xs text-slate-300 hover:border-amber-400 hover:text-amber-300"
                                                        >
                                                            Edit
                                                        </button>
                                                        <button
                                                            type="button"
                                                            onClick={() => void toggleActive(link)}
                                                            className="rounded-md border border-slate-700 px-2.5 py-1 text-xs text-slate-300 hover:border-amber-400 hover:text-amber-300"
                                                        >
                                                            {link.is_active ? 'Disable' : 'Enable'}
                                                        </button>
                                                        <button
                                                            type="button"
                                                            onClick={() => void removeLink(link)}
                                                            className="rounded-md border border-slate-700 px-2.5 py-1 text-xs text-slate-300 hover:border-rose-400 hover:text-rose-300"
                                                        >
                                                            Delete
                                                        </button>
                                                    </>
                                                )}
                                            </div>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>

                    {meta && meta.last_page > 1 && (
                        <div className="flex items-center justify-between border-t border-white/5 px-5 py-3 text-xs text-slate-400">
                            <button
                                type="button"
                                disabled={meta.current_page <= 1}
                                onClick={() => setPage(meta.current_page - 1)}
                                className="rounded-md border border-slate-700 px-3 py-1 disabled:opacity-40"
                            >
                                Previous
                            </button>
                            <span>
                                Page {meta.current_page} / {meta.last_page}
                            </span>
                            <button
                                type="button"
                                disabled={meta.current_page >= meta.last_page}
                                onClick={() => setPage(meta.current_page + 1)}
                                className="rounded-md border border-slate-700 px-3 py-1 disabled:opacity-40"
                            >
                                Next
                            </button>
                        </div>
                    )}
                </section>
            </div>
        </AdminLayout>
    );
}
