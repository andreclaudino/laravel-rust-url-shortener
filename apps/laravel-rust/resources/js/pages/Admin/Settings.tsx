import { useEffect, useState, type FormEvent } from 'react';

import AdminLayout from '../../admin/AdminLayout';
import { ApiError, api, getToken, type Settings as SettingsData } from '../../admin/api';

interface SettingsForm {
    site_title: string;
    redirect_status: number;
    analytics_retention_days: number;
}

export default function Settings() {
    const token = getToken() ?? '';
    const [form, setForm] = useState<SettingsForm | null>(null);
    const [errors, setErrors] = useState<Record<string, string[]>>({});
    const [error, setError] = useState<string | null>(null);
    const [notice, setNotice] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);

    useEffect(() => {
        if (!token) {
            return;
        }

        let active = true;

        api<{ data: SettingsData }>(token, '/settings')
            .then(({ data }) => {
                if (active) {
                    setForm({
                        site_title: data.site_title,
                        redirect_status: data.redirect_status,
                        analytics_retention_days: data.analytics_retention_days,
                    });
                }
            })
            .catch((err: unknown) => {
                if (err instanceof ApiError && err.status === 401) {
                    window.location.reload();

                    return;
                }
                if (active) {
                    setError(err instanceof Error ? err.message : 'Failed to load settings.');
                }
            });

        return () => {
            active = false;
        };
    }, [token]);

    async function save(event: FormEvent) {
        event.preventDefault();

        if (!form) {
            return;
        }

        setSaving(true);
        setErrors({});
        setNotice(null);
        setError(null);

        try {
            await api<{ data: SettingsData }>(token, '/settings', { method: 'PUT', body: JSON.stringify(form) });
            setNotice('Settings saved. The redirect status cache entry was invalidated.');
        } catch (err) {
            if (err instanceof ApiError && err.status === 401) {
                window.location.reload();

                return;
            }
            if (err instanceof ApiError) {
                setErrors(err.errors);
                setError(err.message);
            }
        } finally {
            setSaving(false);
        }
    }

    return (
        <AdminLayout title="Settings" current="settings">
            <div className="max-w-2xl">
                {error && (
                    <p className="mb-4 rounded-lg border border-rose-500/30 bg-rose-500/10 px-4 py-2 text-sm text-rose-300">{error}</p>
                )}
                {notice && (
                    <p className="mb-4 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-4 py-2 text-sm text-emerald-300">
                        {notice}
                    </p>
                )}

                {!form && !error && <p className="text-sm text-slate-500">Loading settings…</p>}

                {form && (
                    <form onSubmit={save} className="flex flex-col gap-5 rounded-xl border border-white/5 bg-slate-900/70 p-6">
                        <div>
                            <h2 className="text-base font-semibold text-white">Public page & redirects</h2>
                            <p className="mt-1 text-xs text-slate-500">
                                Stored in PostgreSQL, validated by Rust structs, cached in Redis for the redirect hot path.
                            </p>
                        </div>

                        <label className="flex flex-col gap-1.5 text-xs text-slate-400">
                            Site title
                            <input
                                value={form.site_title}
                                onChange={(event) => setForm({ ...form, site_title: event.target.value })}
                                className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white outline-none focus:border-amber-400"
                            />
                            {errors.site_title?.map((message) => (
                                <span key={message} className="text-rose-400">
                                    {message}
                                </span>
                            ))}
                        </label>

                        <label className="flex flex-col gap-1.5 text-xs text-slate-400">
                            Redirect status
                            <select
                                value={form.redirect_status}
                                onChange={(event) => setForm({ ...form, redirect_status: Number(event.target.value) })}
                                className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white outline-none focus:border-amber-400"
                            >
                                <option value={302}>302 Found (temporary)</option>
                                <option value={301}>301 Moved Permanently (cached by browsers)</option>
                            </select>
                            {errors.redirect_status?.map((message) => (
                                <span key={message} className="text-rose-400">
                                    {message}
                                </span>
                            ))}
                        </label>

                        <label className="flex flex-col gap-1.5 text-xs text-slate-400">
                            Analytics retention (days)
                            <input
                                type="number"
                                min={1}
                                max={3650}
                                value={form.analytics_retention_days}
                                onChange={(event) =>
                                    setForm({ ...form, analytics_retention_days: Number(event.target.value) })
                                }
                                className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white outline-none focus:border-amber-400"
                            />
                            {errors.analytics_retention_days?.map((message) => (
                                <span key={message} className="text-rose-400">
                                    {message}
                                </span>
                            ))}
                        </label>

                        <div className="flex items-center gap-3">
                            <button
                                type="submit"
                                disabled={saving}
                                className="rounded-lg bg-amber-400 px-5 py-2 text-sm font-semibold text-slate-950 transition hover:bg-amber-300 disabled:opacity-50"
                            >
                                {saving ? 'Saving…' : 'Save settings'}
                            </button>
                        </div>
                    </form>
                )}
            </div>
        </AdminLayout>
    );
}
