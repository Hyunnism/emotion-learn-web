// web/src/app/api/baseline/me/route.ts
import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/admin";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
    try {
        // urutan prioritas: cookie anon_uid > header x-user-id
        const userId =
            req.cookies.get("anon_uid")?.value?.trim() ||
            (req.headers.get("x-user-id") || "").trim() ||
            null;

        if (!userId) {
            // belum punya cookie (belum start sesi) → default aman
            return NextResponse.json({ ok: true, mu_stress01: 0.5 });
        }

        const supa = supabaseAdmin();
        const { data, error } = await supa
            .from("user_baselines")
            .select("mu_stress01")
            .eq("user_id", userId)
            .maybeSingle();

        if (error) throw error;

        const mu = data?.mu_stress01 ?? 0.5;
        return NextResponse.json({ ok: true, mu_stress01: mu });
    } catch {
        return NextResponse.json({ ok: true, mu_stress01: 0.5 });
    }
}
