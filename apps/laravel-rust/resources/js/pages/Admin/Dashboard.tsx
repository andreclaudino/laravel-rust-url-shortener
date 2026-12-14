import { useEffect, useState } from 'react';

import AdminLayout from '../../admin/AdminLayout';
import { BarList, LineChart } from '../../admin/Charts';
import { ApiError, api, formatNumber, getToken, type Stats } from '../../admin/api';

function StatCard({ label, value, hint }: { label: string; value: string; hint: string }) {
    return (
        <div className="rounded-xl border border-white/5 bg-slate-900/70 p-5">
            <p className="text-xs font-medium tracking-wide text-slate-400 uppercase">{label}</p>
            <p className="mt-2 text-3xl font-semibold text-white">{value}</p>
            <p className="mt-1 text-xs text-slate-500">{hint}</p>
        </div>
    );
}

export default function Dashboard() {
    const token = getToken() ?? '';
    const [stats, setStats] = useState<Stats | null>(null);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        if (!token) {
            return;
        }

        let active = true;

        api<Stats>(token, '/stats/overview')
            .then((data) => {
                if (active) {
                    setStats(data);
                }
            })
            .catch((err: unknown) => {
                if (err instanceof ApiError && err.status === 401) {
                    window.location.reload();

                    return;
                }
                if (active) {
                    setError(err instanceof Error ? err.message : 'Failed to load stats.');
                }
            });

        return () => {
            active = false;
        };
    }, [token]);

    return (
        <AdminLayout title="Dashboard" current="dashboard">
            {error && <p className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-4 text-sm text-rose-300">{error}</p>}

            {!stats && !error && <p className="text-sm text-slate-500">Loading analytics…</p>}

            {stats && (
                <div className="flex flex-col gap-6">
                    <section className="grid grid-cols-2 gap-4 xl:grid-cols-4">
                        <StatCard label="Total clicks" value={formatNumber(stats.totals.clicks)} hint="All recorded click events" />
                        <StatCard label="Clicks today" value={formatNumber(stats.totals.clicks_today)} hint="Since 00:00 UTC" />
                        <StatCard label="Links" value={formatNumber(stats.totals.links)} hint="Short links in the database" />
                        <StatCard
                            label="Active links"
                            value={formatNumber(stats.totals.active_links)}
                            hint={`${formatNumber(stats.totals.links - stats.totals.active_links)} disabled`}
                        />
                    </section>

                    <section className="rounded-xl border border-white/5 bg-slate-900/70 p-6">
                        <div className="mb-4 flex items-center justify-between">
                            <div>
                                <h2 className="text-base font-semibold text-white">Clicks per day</h2>
                                <p className="text-xs text-slate-500">Last 14 days</p>
                            </div>
                            <span className="rounded-full border border-amber-400/30 px-2.5 py-1 text-xs text-amber-300">
                                click_events
                            </span>
                        </div>
                        <LineChart points={stats.clicks_per_day.map((row) => ({ label: row.day, value: row.clicks }))} />
                    </section>

                    <section className="grid gap-6 xl:grid-cols-2">
                        <div className="rounded-xl border border-white/5 bg-slate-900/70 p-6">
                            <h2 className="mb-4 text-base font-semibold text-white">Top links</h2>
                            <BarList
                                emptyLabel="No clicks recorded yet."
                                items={stats.top_links.map((link) => ({
                                    label: `/${link.code}`,
                                    sublabel: link.target_url,
                                    value: link.clicks,
                                }))}
                            />
                        </div>
                        <div className="rounded-xl border border-white/5 bg-slate-900/70 p-6">
                            <h2 className="mb-4 text-base font-semibold text-white">Top referrers</h2>
                            <BarList
                                emptyLabel="No referrers recorded yet."
                                items={stats.top_referrers.map((row) => ({
                                    label: row.referrer,
                                    value: row.clicks,
                                }))}
                            />
                        </div>
                    </section>
                </div>
            )}
        </AdminLayout>
    );
}
