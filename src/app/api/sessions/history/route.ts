// web/src/app/api/sessions/history/route.ts
import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/admin";

export const runtime = "nodejs";

export async function GET(req: Request) {
    try {
        const url = new URL(req.url);
        const from = url.searchParams.get("from");
        const to = url.searchParams.get("to");
        const user = url.searchParams.get("user");

        const supa = supabaseAdmin();
        let q = supa
            .from("sessions")
            .select("id, started_at, created_at, duration_sec, sample_count, avg_stress_pct, dominant_emotion, advice, user_id")
            .order("started_at", { ascending: false })
            .limit(50);

        if (from) q = q.gte("started_at", from);
        if (to) q = q.lte("started_at", to);
        if (user) q = q.eq("user_id", user);

        const { data, error } = await q;
        if (error) throw error;

        return NextResponse.json({ ok: true, items: data });
    } catch (e: any) {
        console.error("[sessions/history] error:", e?.message || e);
        return NextResponse.json({ ok: false, message: e.message ?? "failed" }, { status: 500 });
    }
}
