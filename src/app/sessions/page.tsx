// src/app/sessions/page.tsx
import SessionsClient from "@/app/sessions/sessions-client";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function getBaseUrl() {
    if (process.env.NEXT_PUBLIC_SITE_URL) return process.env.NEXT_PUBLIC_SITE_URL;
    if (process.env.VERCEL_URL) return `https://${process.env.VERCEL_URL}`;
    return "http://localhost:3000";
}

async function fetchHistory() {
    const base = getBaseUrl();
    const res = await fetch(`${base}/api/sessions/history`, {
        cache: "no-store",
        headers: { "x-requested-from": "sessions-page" },
    });
    if (!res.ok) return { ok: false, items: [] as any[] };
    return res.json();
}

export default async function SessionsPage() {
    const hist = await fetchHistory();
    return (
        <main className="mx-auto max-w-5xl px-4 py-8">
            <h1 className="text-2xl font-semibold">Sessions Dashboard</h1>
            <p className="text-sm text-gray-500">Daftar sesi terbaru & grafik tren per sesi.</p>
            <div className="mt-6">
                <SessionsClient initialHistory={hist?.items ?? []} />
            </div>
        </main>
    );
}
