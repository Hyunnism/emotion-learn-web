// web/src/app/components/ConsentModal.tsx
"use client";
import { useEffect, useState } from "react";

export default function ConsentModal() {
    const [open, setOpen] = useState(false);

    useEffect(() => {
        try {
            const ok = localStorage.getItem("consent_ok");
            if (!ok) setOpen(true);
        } catch { }
    }, []);

    if (!open) return null;

    const accept = () => {
        try { localStorage.setItem("consent_ok", "1"); } catch { }
        setOpen(false);
    };

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40">
            <div className="w-full max-w-md rounded-xl bg-white p-4 shadow-lg">
                <h2 className="text-lg font-semibold">Persetujuan Pemakaian Kamera</h2>
                <p className="mt-2 text-sm text-gray-600">
                    Aplikasi menganalisis wajah & ketukan keyboard secara lokal. Yang disimpan hanya fitur ringkas & ringkasan sesi.
                    <br />Tidak menyimpan video mentah.
                </p>
                <div className="mt-4 flex justify-end gap-2">
                    <button onClick={() => setOpen(false)} className="rounded border px-3 py-1.5 text-sm">
                        Tutup
                    </button>
                    <button onClick={accept} className="rounded bg-blue-600 px-3 py-1.5 text-sm text-white">
                        Saya Mengerti
                    </button>
                </div>
            </div>
        </div>
    );
}
