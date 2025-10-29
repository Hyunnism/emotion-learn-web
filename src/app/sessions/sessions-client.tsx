// web/src/app/sessions/sessions-client.tsx
"use client";
import { useEffect, useMemo, useState } from "react";
import { LineChart, Line, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from "recharts";

type SessionRow = {
    id: string;
    started_at?: string;
    created_at?: string;
    duration_sec: number | null;
    sample_count: number | null;
    avg_stress_pct: number | null;
    dominant_emotion: string | null;
    advice: string[] | null;
    user_id?: string | null;
};
type DetailResp = { ok: boolean; session?: SessionRow; samples?: { t_offset_sec: number; stress_pct: number; emotion: string }[] };

function fmtDate(iso?: string) {
    if (!iso) return "-";
    try { return new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Jakarta", hour12: false }).format(new Date(iso)); }
    catch { return iso; }
}

export default function SessionsClient({ initialHistory }: { initialHistory: SessionRow[] }) {
    const [history, setHistory] = useState<SessionRow[]>(initialHistory ?? []);
    const [selectedId, setSelectedId] = useState<string | null>(history[0]?.id ?? null);
    const [detail, setDetail] = useState<DetailResp | null>(null);
    const [loading, setLoading] = useState(false);

    // filters
    const [from, setFrom] = useState<string>("");
    const [to, setTo] = useState<string>("");

    const reload = async () => {
        const p = new URLSearchParams();
        if (from) p.set("from", from);
        if (to) p.set("to", to);
        const res = await fetch(`/api/sessions/history?${p.toString()}`, { cache: "no-store", headers: { "x-requested-from": "sessions-client" } });
        const j = await res.json();
        setHistory(j?.items ?? []);
        if ((j?.items ?? []).length) setSelectedId(j.items[0].id);
    };

    useEffect(() => {
        setHistory(initialHistory ?? []);
        if (initialHistory?.length) setSelectedId(initialHistory[0].id);
    }, [initialHistory]);

    useEffect(() => {
        if (!selectedId) return;
        setLoading(true);
        fetch(`/api/sessions/detail?id=${encodeURIComponent(selectedId)}`, { cache: "no-store", headers: { "x-requested-from": "sessions-client" } })
            .then((r) => r.json())
            .then((j) => setDetail(j as DetailResp))
            .catch(() => setDetail(null))
            .finally(() => setLoading(false));
    }, [selectedId]);

    const chartData = useMemo(() => (detail?.samples ?? []).map((s) => ({ x: s.t_offset_sec, stress: s.stress_pct, emotion: s.emotion })), [detail]);
    const whenOf = (s: SessionRow) => fmtDate(s.started_at || s.created_at);

    const exportCSV = async () => {
        if (!selectedId) return;
        const a = document.createElement("a");
        a.href = `/api/sessions/export?id=${encodeURIComponent(selectedId)}`;
        a.download = `session_${selectedId}.csv`;
        document.body.appendChild(a);
        a.click();
        a.remove();
    };

    return (
        <div className="grid gap-6 md:grid-cols-5">
            <div className="md:col-span-2">
                <div className="rounded-xl border p-3 mb-3">
                    <div className="font-medium mb-2">Filter</div>
                    <div className="flex gap-2">
                        <input type="date" className="rounded border px-2 py-1 text-sm" value={from} onChange={(e) => setFrom(e.target.value)} />
                        <input type="date" className="rounded border px-2 py-1 text-sm" value={to} onChange={(e) => setTo(e.target.value)} />
                        <button onClick={reload} className="rounded bg-blue-600 px-3 py-1.5 text-sm text-white">Apply</button>
                    </div>
                </div>
                <div className="rounded-xl border">
                    <div className="border-b p-3 font-medium">Sesi Terbaru</div>
                    <div className="divide-y">
                        {history.length === 0 ? (
                            <div className="p-3 text-sm text-gray-500">Belum ada data.</div>
                        ) : (
                            history.map((s) => (
                                <button key={s.id} onClick={() => setSelectedId(s.id)} className={`w-full text-left p-3 hover:bg-gray-50 ${selectedId === s.id ? "bg-gray-50" : ""}`}>
                                    <div className="flex items-center justify-between">
                                        <div className="text-sm font-medium">{whenOf(s)}</div>
                                        <div className="text-xs text-gray-500">{s.duration_sec ?? 0}s · {s.sample_count ?? 0} sampel</div>
                                    </div>
                                    <div className="mt-1 text-xs text-gray-600">Avg stress: {s.avg_stress_pct ?? 0}% · Emosi: <span className="capitalize">{s.dominant_emotion ?? "neutral"}</span></div>
                                </button>
                            ))
                        )}
                    </div>
                </div>
            </div>

            <div className="md:col-span-3">
                <div className="rounded-xl border p-3">
                    <div className="mb-3 flex items-center justify-between">
                        <div className="font-medium">Grafik Tren Stress</div>
                        <div className="flex items-center gap-2">
                            <button onClick={exportCSV} disabled={!detail?.session} className="rounded border px-2 py-1 text-xs">Export CSV</button>
                            {loading && <div className="text-xs text-gray-500">memuat…</div>}
                        </div>
                    </div>
                    {detail?.session ? (
                        <>
                            <div className="mb-2 text-xs text-gray-500">
                                {whenOf(detail.session)} · Durasi: {detail.session.duration_sec ?? 0}s · Sampel: {detail.session.sample_count ?? 0}
                            </div>
                            <div style={{ width: "100%", height: 280 }}>
                                <ResponsiveContainer>
                                    <LineChart data={chartData}>
                                        <CartesianGrid strokeDasharray="3 3" />
                                        <XAxis dataKey="x" tickFormatter={(v) => `${v}s`} />
                                        <YAxis domain={[0, 100]} tickFormatter={(v) => `${v}%`} />
                                        <Tooltip formatter={(value: any, name: any) => name === "stress" ? [`${value}%`, "Stress"] : [value, name]} labelFormatter={(l) => `Detik ${l}`} />
                                        <Line type="monotone" dataKey="stress" dot={false} />
                                    </LineChart>
                                </ResponsiveContainer>
                            </div>
                            <div className="mt-3 text-sm">
                                Emosi dominan sesi: <span className="font-semibold capitalize">{detail.session.dominant_emotion ?? "neutral"}</span>
                            </div>
                        </>
                    ) : (
                        <div className="py-10 text-center text-sm text-gray-500">Pilih satu sesi di panel kiri untuk melihat grafik.</div>
                    )}
                </div>
            </div>
        </div>
    );
}
