// web/src/app/api/sessions/export/route.ts
import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/admin";

export const runtime = "nodejs";

export async function GET(req: Request) {
    const url = new URL(req.url);
    const id = url.searchParams.get("id");
    if (!id) return NextResponse.json({ ok: false, message: "id required" }, { status: 400 });

    const supa = supabaseAdmin();
    const { data, error } = await supa
        .from("session_samples")
        .select("t_offset_sec, stress_pct, emotion")
        .eq("session_id", id)
        .order("t_offset_sec", { ascending: true });

    if (error) return NextResponse.json({ ok: false, message: error.message }, { status: 500 });

    let csv = "t_offset_sec,stress_pct,emotion\n";
    for (const r of data ?? []) csv += `${r.t_offset_sec},${r.stress_pct},${r.emotion}\n`;

    return new NextResponse(csv, {
        status: 200,
        headers: {
            "Content-Type": "text/csv; charset=utf-8",
            "Content-Disposition": `attachment; filename="session_${id}.csv"`,
        },
    });
}
