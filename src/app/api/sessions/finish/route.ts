// web/src/app/api/sessions/finish/route.ts
import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/admin";

export const runtime = "nodejs";

function readCookieUid(req: NextRequest): string | null {
    return req.cookies.get("anon_uid")?.value?.trim() || null;
}
function readHeaderUid(req: NextRequest): string | null {
    const uid = (req.headers.get("x-user-id") || "").trim();
    return uid || null;
}

export async function POST(req: NextRequest) {
    try {
        const body = await req.json();
        let {
            sessionId,
            durationSec,
            sampleCount,
            avgStressPct,
            dominantEmotion,
            advice,
            notes,
            visValenceMean,
            visArousalMean,
            meanIkiMs,
            meanPauseMs,
        } = body ?? {};
        if (!sessionId) {
            return NextResponse.json({ ok: false, message: "sessionId required" }, { status: 400 });
        }

        // Normalisasi aman (hindari null masuk DB saat timeout)
        const duration = Number.isFinite(durationSec) ? Math.max(0, Math.floor(durationSec)) : 0;
        const samples = Number.isFinite(sampleCount) ? Math.max(0, Math.floor(sampleCount)) : 0;
        const stressPct = typeof avgStressPct === "number" ? Math.max(0, Math.min(100, Math.round(avgStressPct))) : 50;
        const domEmotion = (typeof dominantEmotion === "string" && ["neutral", "joy", "sad", "anger", "fear", "disgust", "surprise"].includes(dominantEmotion))
            ? dominantEmotion : "neutral";
        const adviceArr = Array.isArray(advice) ? (advice as string[]) : [];

        const supa = supabaseAdmin();

        // pastikan row sesi ada (ambil user_id jika sudah terset)
        const { data: sessRow, error: e0 } = await supa
            .from("sessions")
            .select("id, user_id")
            .eq("id", String(sessionId))
            .single();
        if (e0) throw e0;

        // kandidat userId: cookie > header > yang sudah di row
        const cookieUid = readCookieUid(req);
        const headerUid = readHeaderUid(req);
        const candidateUid = cookieUid || headerUid || (sessRow?.user_id ?? null);

        const updatePayload: any = {
            ended_at: new Date().toISOString(),
            duration_sec: duration,
            sample_count: samples,
            avg_stress_pct: stressPct,
            dominant_emotion: domEmotion,
            advice: adviceArr,
            notes: typeof notes === "string" ? notes : null,
        };
        if (!sessRow?.user_id && candidateUid) updatePayload.user_id = candidateUid;

        const { data, error } = await supa
            .from("sessions")
            .update(updatePayload)
            .eq("id", String(sessionId))
            .select("id, user_id, avg_stress_pct")
            .single();
        if (error) throw error;

        // ==== baseline moving average (anon user) ====
        const userId = (data as any).user_id || candidateUid;
        const avgPct = (data as any).avg_stress_pct as number | null;

        if (userId) {
            const { data: base, error: e1 } = await supa
                .from("user_baselines")
                .select("mu_stress01, sessions_count, mean_iki_ms, mean_pause_ms, vis_valence_mean, vis_arousal_mean")
                .eq("user_id", userId)
                .maybeSingle();
            if (e1) throw e1;

            const oldN = Number(base?.sessions_count ?? 0);
            const newN = oldN + 1;
            const avgUp = (oldVal: number | null | undefined, sample: number | null | undefined) => {
                if (typeof sample !== "number" || Number.isNaN(sample)) return oldVal ?? null;
                if (oldVal == null || Number.isNaN(oldVal)) return sample;
                return (oldVal * oldN + sample) / newN;
            };

            const muSample = (typeof avgPct === "number") ? Math.max(0, Math.min(1, avgPct / 100)) : 0.5;
            const newMu = avgUp(base?.mu_stress01 ?? 0.5, muSample) ?? 0.5;
            const newValence = avgUp(base?.vis_valence_mean ?? null, typeof visValenceMean === "number" ? Math.max(0, Math.min(1, visValenceMean)) : null);
            const newArousal = avgUp(base?.vis_arousal_mean ?? null, typeof visArousalMean === "number" ? Math.max(0, Math.min(1, visArousalMean)) : null);
            const newIki = avgUp(base?.mean_iki_ms ?? null, typeof meanIkiMs === "number" ? Math.max(0, Math.floor(meanIkiMs)) : null);
            const newPause = avgUp(base?.mean_pause_ms ?? null, typeof meanPauseMs === "number" ? Math.max(0, Math.floor(meanPauseMs)) : null);

            const { error: e2 } = await supa
                .from("user_baselines")
                .upsert(
                    {
                        user_id: userId,
                        sessions_count: newN,
                        mu_stress01: newMu,
                        vis_valence_mean: newValence,
                        vis_arousal_mean: newArousal,
                        mean_iki_ms: newIki,
                        mean_pause_ms: newPause,
                        updated_at: new Date().toISOString(),
                    },
                    { onConflict: "user_id" }
                );
            if (e2) throw e2;
        }

        return NextResponse.json({ ok: true, id: data.id });
    } catch (e: any) {
        console.error("[sessions/finish] error:", e?.message || e);
        return NextResponse.json({ ok: false, message: e.message ?? "failed" }, { status: 500 });
    }
}
