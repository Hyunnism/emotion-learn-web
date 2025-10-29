// web/src/app/worker-encoder.js
self.onmessage = async (e) => {
    const bmp = e.data?.bitmap;
    if (!bmp) return;

    // WebCodecs → cepat & low-latency
    if ("ImageEncoder" in self) {
        try {
            const encoder = new ImageEncoder({
                type: "image/jpeg",
                quality: 0.68, // cukup bagus, ukuran kecil
                width: bmp.width,
                height: bmp.height,
            });
            const { encoded } = await encoder.encode(bmp);
            const ab = await encoded.arrayBuffer();
            self.postMessage(ab, [ab]);
            bmp.close();
            return;
        } catch (err) {
            // fallback ke canvas
        }
    }

    // Fallback canvas
    try {
        const off = new OffscreenCanvas(bmp.width, bmp.height);
        const ctx = off.getContext("2d");
        ctx.drawImage(bmp, 0, 0);
        bmp.close();
        const blob = await off.convertToBlob({ type: "image/jpeg", quality: 0.7 });
        const ab = await blob.arrayBuffer();
        self.postMessage(ab, [ab]);
    } catch {
        try { bmp.close(); } catch { }
    }
};
