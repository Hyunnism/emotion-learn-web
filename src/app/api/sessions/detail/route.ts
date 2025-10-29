import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/admin";

export const runtime = "nodejs";

export async function GET(req: Request) {
    try {
        const url = new URL(req.url);
        const id = url.searchParams.get("id");
        if (!id) {
            return NextResponse.json({ ok: false, message: "id required" }, { status: 400 });
        }

        const supa = supabaseAdmin();
        const { data: sess, error: e1 } = await supa
            .from("sessions")
            .select(
                "id, started_at, created_at, duration_sec, sample_count, avg_stress_pct, dominant_emotion, advice"
            )
            .eq("id", String(id))
            .single();
        if (e1) throw e1;

        const { data: samples, error: e2 } = await supa
            .from("session_samples")
            .select("t_offset_sec, stress_pct, emotion")
            .eq("session_id", String(id))
            .order("t_offset_sec", { ascending: true });
        if (e2) throw e2;

        return NextResponse.json({ ok: true, session: sess, samples });
    } catch (e: any) {
        console.error("[sessions/detail] error:", e?.message || e);
        return NextResponse.json({ ok: false, message: e.message ?? "failed" }, { status: 500 });
    }
}
