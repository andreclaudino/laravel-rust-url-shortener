import { Link } from '@inertiajs/react';
import { useState, type FormEvent, type ReactNode } from 'react';

import { getToken, setToken } from './api';

interface AdminLayoutProps {
    title: string;
    current: 'dashboard' | 'links' | 'settings';
    children: ReactNode;
}

const navItems: { key: AdminLayoutProps['current']; href: string; label: string }[] = [
    { key: 'dashboard', href: '/admin', label: 'Dashboard' },
    { key: 'links', href: '/admin/links', label: 'Links' },
    { key: 'settings', href: '/admin/settings', label: 'Settings' },
];

export default function AdminLayout({ title, current, children }: AdminLayoutProps) {
    const token = getToken();
    const [draft, setDraft] = useState('');
    const [error, setError] = useState<string | null>(null);

    function connect(event: FormEvent) {
        event.preventDefault();
        const value = draft.trim();

        if (!value) {
            setError('Enter the admin token to continue.');

            return;
        }

        setToken(value);
        window.location.reload();
    }

    function disconnect() {
        setToken(null);
        window.location.reload();
    }

    if (!token) {
        return (
            <div className="flex min-h-screen items-center justify-center bg-slate-950 px-6 text-slate-100">
                <form
                    onSubmit={connect}
                    className="w-full max-w-md rounded-2xl border border-amber-400/20 bg-slate-900/80 p-8 shadow-2xl shadow-black/40"
                >
                    <p className="text-xs font-semibold tracking-[0.2em] text-amber-400 uppercase">LinkShort Admin</p>
                    <h1 className="mt-2 text-2xl font-semibold text-white">Connect your admin token</h1>
                    <p className="mt-2 text-sm leading-relaxed text-slate-400">
                        Every admin request to <code className="text-amber-300">/api/admin/*</code> is authenticated with
                        the token configured in <code className="text-amber-300">ADMIN_TOKEN</code>.
                    </p>
                    <label className="mt-6 block text-xs font-medium tracking-wide text-slate-400 uppercase" htmlFor="token">
                        Admin token
                    </label>
                    <input
                        id="token"
                        type="password"
                        autoComplete="off"
                        value={draft}
                        onChange={(event) => setDraft(event.target.value)}
                        placeholder="Paste ADMIN_TOKEN"
                        className="mt-2 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white outline-none focus:border-amber-400"
                    />
                    {error && <p className="mt-2 text-sm text-rose-400">{error}</p>}
                    <button
                        type="submit"
                        className="mt-5 w-full rounded-lg bg-amber-400 px-4 py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-amber-300"
                    >
                        Connect
                    </button>
                </form>
            </div>
        );
    }

    return (
        <div className="flex min-h-screen bg-slate-950 text-slate-100">
                <aside className="flex w-60 shrink-0 flex-col border-r border-white/5 bg-slate-900/60 px-4 py-6">
                    <div className="px-2">
                        <p className="text-xs font-semibold tracking-[0.2em] text-amber-400 uppercase">LinkShort</p>
                        <p className="mt-1 text-sm text-slate-400">Laravel Rust lab</p>
                    </div>

                    <nav className="mt-8 flex flex-col gap-1">
                        {navItems.map((item) => (
                            <Link
                                key={item.key}
                                href={item.href}
                                className={`rounded-lg px-3 py-2 text-sm font-medium transition ${
                                    current === item.key
                                        ? 'bg-amber-400/10 text-amber-300'
                                        : 'text-slate-400 hover:bg-white/5 hover:text-white'
                                }`}
                            >
                                {item.label}
                            </Link>
                        ))}
                    </nav>

                    <div className="mt-auto rounded-lg border border-white/5 bg-slate-950/60 p-3">
                        <p className="text-xs text-slate-500">Authenticated via</p>
                        <p className="mt-1 font-mono text-xs text-slate-300">X-Admin-Token</p>
                        <button
                            type="button"
                            onClick={disconnect}
                            className="mt-3 w-full rounded-md border border-slate-700 px-2 py-1.5 text-xs text-slate-300 transition hover:border-rose-400/60 hover:text-rose-300"
                        >
                            Disconnect
                        </button>
                    </div>
                </aside>

                <main className="min-w-0 flex-1 px-8 py-8">
                    <header className="mb-8 flex items-end justify-between gap-4">
                        <div>
                            <h1 className="text-2xl font-semibold text-white">{title}</h1>
                            <p className="mt-1 text-sm text-slate-400">URL shortener admin · runs on Laravel Rust</p>
                        </div>
                    </header>
                    {children}
                </main>
        </div>
    );
}
