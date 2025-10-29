// web/src/app/api/sessions/samples/route.ts
import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/admin";

export const runtime = "nodejs";

type SampleRow = {
    t_offset_sec: number;
    stress_pct: number;
    emotion: string;
};

export async function POST(req: NextRequest) {
    try {
        const body = await req.json();
        const { sessionId, samples } = body ?? {};
        if (!sessionId || !Array.isArray(samples) || samples.length === 0) {
            return NextResponse.json(
                { ok: false, message: "sessionId & samples required" },
                { status: 400 }
            );
        }

        const uid = req.cookies.get("anon_uid")?.value?.trim() || null;

        const rows = (samples as SampleRow[]).map((s) => ({
            session_id: String(sessionId),
            t_offset_sec: Math.max(0, Math.floor(Number(s.t_offset_sec) || 0)),
            stress_pct: Math.max(0, Math.min(100, Math.round(Number(s.stress_pct) || 0))),
            emotion: String(s.emotion || "neutral"),
            user_id: uid,
        }));

        const supa = supabaseAdmin();
        const { error } = await supa.from("session_samples").insert(rows);
        if (error) throw error;

        console.log("[sessions/samples] inserted:", rows.length);
        return NextResponse.json({ ok: true, inserted: rows.length });
    } catch (e: any) {
        console.error("[sessions/samples] error:", e?.message || e);
        return NextResponse.json({ ok: false, message: e.message ?? "failed" }, { status: 500 });
    }
}
