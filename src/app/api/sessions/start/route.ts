// web/src/app/api/sessions/start/route.ts
import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/admin";

export const runtime = "nodejs";

function readHeaderUid(req: NextRequest): string | null {
    const uid = (req.headers.get("x-user-id") || "").trim();
    return uid || null;
}

function getOrCreateAnonUid(req: NextRequest, res: NextResponse): string {
    const exist = req.cookies.get("anon_uid")?.value?.trim();
    if (exist) return exist;

    const uid = crypto.randomUUID(); // Node 18+ built-in
    res.cookies.set("anon_uid", uid, {
        httpOnly: true,
        sameSite: "lax",
        secure: process.env.NODE_ENV === "production",
        path: "/",
        maxAge: 60 * 60 * 24 * 365, // 1 tahun
    });
    return uid;
}

export async function POST(req: NextRequest) {
    const res = NextResponse.json({ ok: false }, { status: 200 }); // placeholder; akan ditimpa
    try {
        const ua = req.headers.get("user-agent") || "";
        const supa = supabaseAdmin();

        // 1) ambil dari header kalau ada (opsional)
        let userId = readHeaderUid(req);

        // 2) kalau header kosong → pakai cookie anon_uid (buat baru jika belum ada)
        if (!userId) userId = getOrCreateAnonUid(req, res);

        // 3) insert sesi dgn user_id
        const payload: any = { client_agent: ua, user_id: userId };
        const { data, error } = await supa
            .from("sessions")
            .insert(payload)
            .select("id, started_at, user_id")
            .single();

        if (error) throw error;
        if (!data) throw new Error("No data returned from insert");

        const out = NextResponse.json({
            ok: true,
            sessionId: data.id,
            startedAt: data.started_at,
            userId: data.user_id ?? null,
        });
        // pastikan cookie ikut terkirim kalau baru dibuat
        for (const c of res.cookies.getAll()) out.cookies.set(c);
        return out;
    } catch (e: any) {
        console.error("[sessions/start] error:", e?.message || e);
        return NextResponse.json({ ok: false, message: e.message ?? "failed" }, { status: 500 });
    }
}
