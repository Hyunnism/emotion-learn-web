// web/src/app/page.tsx
"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import ConsentModal from "@/app/components/ConsentModal";

type WsState =
  | "idle"
  | "requesting-camera"
  | "camera-on"
  | "streaming"
  | "disconnected"
  | "ws-error"
  | "camera-error";

type Sample = { t: number; stress01: number; emotion: string };
type HistoryItem = {
  at: string;
  avgStressPct: number;
  dominantEmotion: string;
  sampleCount: number;
  durationSec: number;
  advice: string[];
};

const TARGET_MS = 66; // ~15 fps, latensi rendah

// ====== NEW: resolve base WS origin (local vs production) ======
function resolveWsBase() {
  if (typeof window === "undefined") return ""; // SSR guard
  const envHost = process.env.NEXT_PUBLIC_API_WS_HOST; // contoh: "api.tanganawan.my.id"
  const isLocal =
    location.hostname === "localhost" ||
    location.hostname === "127.0.0.1";
  const host = envHost && envHost.trim().length > 0
    ? envHost.trim()
    : (isLocal ? "localhost:8002" : "api.tanganawan.my.id");
  const scheme = location.protocol === "https:" ? "wss" : "ws";
  return `${scheme}://${host}`;
}

function connectWS(url: string, onMsg: (ev: MessageEvent) => void) {
  let ws: WebSocket | null = null;
  let retry = 0;
  let closed = false;
  let timer: any = null;

  const open = () => {
    if (closed) return;
    try {
      ws = new WebSocket(url);
      ws.onmessage = onMsg;
      ws.onopen = () => { retry = 0; };
      ws.onclose = () => {
        if (closed) return;
        const delay = Math.min(1000 * 2 ** retry, 8000);
        timer = setTimeout(open, delay);
        retry++;
      };
      ws.onerror = () => { try { ws?.close(); } catch { } };
    } catch {
      timer = setTimeout(open, 1000);
    }
  };
  open();

  return {
    send: (b: ArrayBuffer | string) => { if (ws?.readyState === WebSocket.OPEN) ws.send(b); },
    close: () => {
      closed = true;
      try { if (timer) clearTimeout(timer); } catch { }
      try { if (ws?.readyState === WebSocket.OPEN) ws.send('{"type":"bye"}'); } catch { }
      try { ws?.close(); } catch { }
      ws = null;
    },
    get readyState() { return ws?.readyState ?? WebSocket.CLOSED; },
  };
}

function fmtMMSS(msLeft: number) {
  const sec = Math.max(0, Math.ceil(msLeft / 1000));
  const m = Math.floor(sec / 60).toString().padStart(2, "0");
  const s = (sec % 60).toString().padStart(2, "0");
  return `${m}:${s}`;
}

function makeAdvice(avgStressPct: number, dominantEmotion: string): string[] {
  const tips: string[] = [];
  if (avgStressPct >= 70) {
    tips.push(
      "Coba teknik pernapasan 4-7-8 selama 2 menit.",
      "Jeda sejenak: berdiri & jalan 3–5 menit.",
      "Hindari keputusan penting dalam 1 jam ke depan."
    );
  } else if (avgStressPct >= 40) {
    tips.push("Fokus tunggal 10 menit (matikan notifikasi).", "Minum air & atur postur duduk.");
  } else {
    tips.push("Pertahankan ritme baik ini, lanjutkan dengan target kecil berikutnya.");
  }
  const emo = dominantEmotion.toLowerCase();
  if (emo === "sad") tips.push("Tulis 3 hal yang kamu syukuri hari ini.");
  if (emo === "anger") tips.push("Tunda balasan/emails sensitif; tulis draf dulu.");
  if (emo === "fear") tips.push("Pecah tugas besar jadi langkah 5 menit pertama.");
  if (emo === "joy") tips.push("Catat momen positif ini sebagai penguat motivasi.");
  if (emo === "surprise") tips.push("Evaluasi perubahan baru, atur prioritas cepat.");
  return Array.from(new Set(tips)).slice(0, 4);
}

function downsampleTo5s(
  arr: { t: number; stress01: number; emotion: string }[],
  sessionStartTs: number
) {
  const bucketMs = 5000;
  const buckets = new Map<number, { sum: number; n: number; emos: Record<string, number> }>();
  for (const x of arr) {
    const offsetMs = Math.max(0, x.t - sessionStartTs);
    const b = Math.floor(offsetMs / bucketMs);
    const cur = buckets.get(b) ?? { sum: 0, n: 0, emos: {} };
    cur.sum += x.stress01; cur.n += 1;
    cur.emos[x.emotion] = (cur.emos[x.emotion] ?? 0) + 1;
    buckets.set(b, cur);
  }
  return Array.from(buckets.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([b, v]) => {
      const avg01 = v.n ? v.sum / v.n : 0;
      const emotion = Object.entries(v.emos).sort((a, b) => b[1] - a[1])[0]?.[0] ?? "neutral";
      return { t_offset_sec: (b + 1) * 5, stress_pct: Math.round(avg01 * 100), emotion };
    });
}

const actionIcon: Record<"senyum" | "marah" | "sedih" | "netral", string> = {
  senyum: "🙂",
  sedih: "☹️",
  marah: "😠",
  netral: "😐",
};

function sendJsonKeepalive(url: string, body: any) {
  try {
    if ("sendBeacon" in navigator) {
      const blob = new Blob([JSON.stringify(body)], { type: "application/json" });
      return navigator.sendBeacon(url, blob);
    }
  } catch { }
  return fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    cache: "no-store",
    credentials: "include",
    keepalive: true,
    body: JSON.stringify(body),
  });
}

export default function Home() {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const overlayRef = useRef<HTMLCanvasElement | null>(null);

  const wsFramesRef = useRef<ReturnType<typeof connectWS> | null>(null);
  const wsKeysRef = useRef<ReturnType<typeof connectWS> | null>(null);
  const workerRef = useRef<Worker | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const offscreenRef = useRef<OffscreenCanvas | null>(null);
  const lastSentRef = useRef<number>(0);
  const rafRef = useRef<number | null>(null);

  const sessionStartRef = useRef<number | null>(null);
  const stoppingRef = useRef<boolean>(false);
  const timerIdRef = useRef<number | null>(null);
  const hardTimeoutRef = useRef<number | null>(null);

  const [wsState, setWsState] = useState<WsState>("idle");
  const [running, setRunning] = useState(false);
  const [deadline, setDeadline] = useState<number | null>(null);
  const [timeLeft, setTimeLeft] = useState<number>(0);

  const [liveStressPct, setLiveStressPct] = useState(0);
  const [liveEmotion, setLiveEmotion] = useState("neutral");
  const [liveAction, setLiveAction] = useState<"senyum" | "marah" | "sedih" | "netral">("netral");
  const [faceOk, setFaceOk] = useState<boolean | null>(null);
  const [quality, setQuality] = useState<number | null>(null);

  const samplesRef = useRef<Sample[]>([]);
  const [sessionId, setSessionId] = useState<string | null>(null);

  const [summary, setSummary] = useState<{
    avgStressPct: number;
    dominantEmotion: string;
    sampleCount: number;
    durationSec: number;
    advice: string[];
  } | null>(null);

  const valenceSumRef = useRef<number>(0);
  const arousalSumRef = useRef<number>(0);
  const visCountRef = useRef<number>(0);
  const keyDownTimesRef = useRef<number[]>([]);

  function drawOverlay(
    data:
      | Record<string, [number, number][]>
      | { mesh?: { pts: [number, number][]; paths: Record<string, [number, number][]> } }
      | undefined
  ) {
    const cvs = overlayRef.current;
    const v = videoRef.current;
    if (!cvs || !v || !data) return;
    const w = v.clientWidth || v.videoWidth || 640;
    const h = v.clientHeight || v.videoHeight || 360;
    if (w <= 0 || h <= 0) return;
    if (cvs.width !== w || cvs.height !== h) { cvs.width = w; cvs.height = h; }
    const ctx = cvs.getContext("2d")!;
    ctx.clearRect(0, 0, w, h);
    ctx.lineWidth = Math.max(2, Math.round(w / 320));
    ctx.strokeStyle = "rgba(0,255,0,0.9)";

    const anyData = data as any;
    if (anyData.mesh && anyData.mesh.paths) {
      const paths = anyData.mesh.paths as Record<string, [number, number][]>;
      for (const pts of Object.values(paths)) {
        if (!pts || pts.length < 2) continue;
        ctx.beginPath();
        ctx.moveTo(pts[0][0] * w, pts[0][1] * h);
        for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0] * w, pts[i][1] * h);
        ctx.closePath(); ctx.stroke();
      }
      return;
    }

    for (const [group, pts] of Object.entries(data as Record<string, [number, number][]>)) {
      if (!Array.isArray(pts) || pts.length < 2) continue;
      ctx.beginPath();
      ctx.moveTo(pts[0][0] * w, pts[0][1] * h);
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0] * w, pts[i][1] * h);
      if (group === "mouth" || group === "rect") ctx.closePath();
      ctx.stroke();
    }
  }

  const cleanup = useCallback(() => {
    try { if (rafRef.current) cancelAnimationFrame(rafRef.current); } catch { }
    rafRef.current = null;
    try { workerRef.current?.terminate(); } catch { }
    workerRef.current = null;
    try { wsFramesRef.current?.close(); } catch { }
    wsFramesRef.current = null;
    try { wsKeysRef.current?.close(); } catch { }
    wsKeysRef.current = null;
    try { mediaStreamRef.current?.getTracks().forEach((t) => t.stop()); } catch { }
    mediaStreamRef.current = null;
    try { if (videoRef.current) (videoRef.current as any).srcObject = null; } catch { }
    offscreenRef.current = null;
    lastSentRef.current = 0;
    sessionStartRef.current = null;
    valenceSumRef.current = 0;
    arousalSumRef.current = 0;
    visCountRef.current = 0;
    keyDownTimesRef.current = [];
    try {
      const cvs = overlayRef.current;
      const ctx = cvs?.getContext("2d");
      if (ctx && cvs) ctx.clearRect(0, 0, cvs.width, cvs.height);
    } catch { }
    if (timerIdRef.current) { clearInterval(timerIdRef.current); timerIdRef.current = null; }
    if (hardTimeoutRef.current) { clearTimeout(hardTimeoutRef.current); hardTimeoutRef.current = null; }
    stoppingRef.current = false;
  }, []);

  const stopSession = useCallback(async (reason: "timeout" | "manual") => {
    if (!running || stoppingRef.current) return;
    stoppingRef.current = true;

    setRunning(false);
    setDeadline(null);
    setTimeLeft(0);

    if (rafRef.current) { cancelAnimationFrame(rafRef.current); rafRef.current = null; }

    try {
      if (wsKeysRef.current) {
        const kd = (wsKeysRef.current as any)._kd as (e: KeyboardEvent) => void;
        const ku = (wsKeysRef.current as any)._ku as (e: KeyboardEvent) => void;
        if (kd) window.removeEventListener("keydown", kd);
        if (ku) window.removeEventListener("keyup", ku);
      }
    } catch { }

    const arr = samplesRef.current.slice();
    const startedTs = sessionStartRef.current ?? Date.now();

    const durSec =
      arr.length > 0
        ? Math.round((arr[arr.length - 1].t - arr[0].t) / 1000)
        : reason === "timeout"
          ? 300
          : 0;

    const avgStress =
      arr.length > 0
        ? arr.reduce((s, x) => s + x.stress01, 0) / arr.length
        : Math.max(0, Math.min(1, liveStressPct / 100));
    const avgStressPct = Math.round(avgStress * 100);

    const counts = new Map<string, number>();
    for (const s of arr) counts.set(s.emotion, (counts.get(s.emotion) ?? 0) + 1);
    const dominantEmotion =
      arr.length > 0
        ? Array.from(counts.entries()).sort((a, b) => b[1] - a[1])[0][0]
        : (liveEmotion || "neutral");

    const visCount = visCountRef.current || 0;
    const visValenceMean = visCount > 0 ? +(valenceSumRef.current / visCount).toFixed(4) : null;
    const visArousalMean = visCount > 0 ? +(arousalSumRef.current / visCount).toFixed(4) : null;

    const times = keyDownTimesRef.current.slice().sort((a, b) => a - b);
    const intervals = times.length >= 2 ? times.slice(1).map((t, i) => t - times[i]) : [];
    const meanIkiMs = intervals.length ? Math.round(intervals.reduce((s, x) => s + x, 0) / intervals.length) : null;
    const pauses = intervals.filter((d) => d >= 1500);
    const meanPauseMs = pauses.length ? Math.round(pauses.reduce((s, x) => s + x, 0) / pauses.length) : null;

    const advice = makeAdvice(avgStressPct, dominantEmotion);
    const result = { avgStressPct, dominantEmotion, sampleCount: arr.length, durationSec: durSec, advice };
    setSummary(result);

    try {
      const key = "emotion_sessions";
      const prev = JSON.parse(localStorage.getItem(key) || "[]") as HistoryItem[];
      prev.unshift({ at: new Date().toISOString(), ...result });
      localStorage.setItem(key, JSON.stringify(prev.slice(0, 20)));
    } catch { }

    try {
      if (sessionId) {
        if (arr.length > 0 && startedTs) {
          const ds = downsampleTo5s(arr, startedTs);
          if (ds.length > 0) {
            await fetch("/api/sessions/samples", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              cache: "no-store",
              credentials: "include",
              body: JSON.stringify({ sessionId, samples: ds }),
            });
          }
        }
        await sendJsonKeepalive("/api/sessions/finish", {
          sessionId,
          durationSec: durSec,
          sampleCount: arr.length,
          avgStressPct,
          dominantEmotion,
          advice,
          visValenceMean,
          visArousalMean,
          meanIkiMs,
          meanPauseMs,
        });
      }
    } catch (e) {
      console.error("Persist error:", e);
    }

    try { wsFramesRef.current?.send('{"type":"bye"}'); } catch { }

    cleanup();
    setSessionId(null);
    setWsState("disconnected");
    setTimeout(() => setWsState("idle"), 50);
  }, [cleanup, liveEmotion, liveStressPct, running, sessionId]);

  const renderLoop = useCallback(() => {
    const v = videoRef.current;
    if (!v) return;

    if (running && deadline && Date.now() >= deadline) {
      Promise.resolve().then(() => stopSession("timeout"));
      return;
    }

    if (!offscreenRef.current) offscreenRef.current = new OffscreenCanvas(224, 224);
    const off = offscreenRef.current;
    const ctx = off.getContext("2d")!;

    if ((v as any).readyState >= 2) {
      createImageBitmap(v, { resizeWidth: 224, resizeHeight: 224 }).then((bmp) => {
        ctx.drawImage(bmp, 0, 0);
        bmp.close();
        const now = performance.now();
        if (
          now - lastSentRef.current > TARGET_MS &&
          workerRef.current &&
          wsFramesRef.current?.readyState === WebSocket.OPEN
        ) {
          createImageBitmap(off).then((bb) => {
            workerRef.current!.postMessage({ bitmap: bb }, [bb]);
          });
        }
      });
    }
    rafRef.current = requestAnimationFrame(renderLoop);
  }, [running, deadline, stopSession]);

  // Auto-resize overlay
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    const upd = () => {
      const cvs = overlayRef.current;
      if (!cvs) return;
      const w = v.clientWidth || v.videoWidth || 640;
      const h = v.clientHeight || v.videoHeight || 360;
      if (w > 0 && h > 0) { cvs.width = w; cvs.height = h; }
    };
    upd();
    const ro = new ResizeObserver(upd);
    ro.observe(v);
    window.addEventListener("resize", upd);
    return () => { try { ro.disconnect(); } catch { } window.removeEventListener("resize", upd); };
  }, []);

  // Countdown + hard-timeout
  useEffect(() => {
    if (timerIdRef.current) { clearInterval(timerIdRef.current); timerIdRef.current = null; }
    if (hardTimeoutRef.current) { clearTimeout(hardTimeoutRef.current); hardTimeoutRef.current = null; }

    if (!running || !deadline) return;

    timerIdRef.current = window.setInterval(() => {
      const left = Math.max(0, deadline - Date.now());
      setTimeLeft(left);
      if (left <= 0) {
        if (timerIdRef.current) { clearInterval(timerIdRef.current); timerIdRef.current = null; }
        if (hardTimeoutRef.current) { clearTimeout(hardTimeoutRef.current); hardTimeoutRef.current = null; }
        stopSession("timeout");
      }
    }, 250);

    const ms = Math.max(0, deadline - Date.now());
    hardTimeoutRef.current = window.setTimeout(() => {
      stopSession("timeout");
    }, ms + 50);

    return () => {
      if (timerIdRef.current) { clearInterval(timerIdRef.current); timerIdRef.current = null; }
      if (hardTimeoutRef.current) { clearTimeout(hardTimeoutRef.current); hardTimeoutRef.current = null; }
    };
  }, [running, deadline, stopSession]);

  const startSession = useCallback(async () => {
    if (running) return;
    stoppingRef.current = false;
    setSummary(null);
    samplesRef.current = [];
    setRunning(true);
    setWsState("requesting-camera");
    const dl = Date.now() + 5 * 60 * 1000;
    setDeadline(dl);
    setTimeLeft(dl - Date.now());

    // Mulai sesi (disimpan di Next.js API kamu, tetap relative)
    const startResp = await fetch("/api/sessions/start", {
      method: "POST",
      cache: "no-store",
      credentials: "include",
    });
    const startJson = await startResp.json().catch(() => null);
    if (!startJson?.ok || !startJson.sessionId) {
      setRunning(false); setWsState("ws-error");
      alert("Gagal membuat sesi di server.");
      return;
    }
    setSessionId(startJson.sessionId as string);

    let mu = 0.5;
    try {
      const b = await fetch("/api/baseline/me", { cache: "no-store", credentials: "include" });
      const j = await b.json();
      if (j?.ok && typeof j.mu_stress01 === "number") mu = j.mu_stress01;
    } catch { }

    sessionStartRef.current = Date.now();

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: 640, height: 360, frameRate: { ideal: 30, max: 30 } },
        audio: false,
      });
      mediaStreamRef.current = stream;
      const el = videoRef.current!;
      (el as any).srcObject = stream;
      el.muted = true; el.playsInline = true;
      await el.play().catch(() => { });
      setWsState("camera-on");
    } catch {
      setRunning(false); setWsState("camera-error");
      alert("Tidak bisa akses kamera.");
      return;
    }

    // Worker encoder tetap sama
    workerRef.current = new Worker(new URL("./worker-encoder.js", import.meta.url));
    workerRef.current.onmessage = (e) => {
      const buf = e.data as ArrayBuffer;
      try { wsFramesRef.current?.send(buf); lastSentRef.current = performance.now(); } catch { }
    };

    // ====== NEW: pakai base yang sudah di-resolve (wss pada production) ======
    const WS_BASE = resolveWsBase();

    const frames = connectWS(
      `${WS_BASE}/ws/frames?mu=${encodeURIComponent(String(mu))}`,
      (ev) => {
        try {
          const data = JSON.parse(ev.data) as {
            stress?: number; stress_pct?: number; emotion?: string;
            arousal?: number; valence?: number;
            action?: "senyum" | "marah" | "sedih" | "netral";
            action_conf?: number; face_ok?: boolean; quality?: number;
            overlay?:
            | Record<string, [number, number][]>
            | { mesh?: { pts: [number, number][]; paths: Record<string, [number, number][]> } };
          };
          const hasPct = typeof data.stress_pct === "number";
          if (typeof data.stress === "number" || hasPct) {
            const pct = hasPct ? Math.max(0, Math.min(100, Math.round(data.stress_pct!)))
              : Math.round((data.stress as number) * 100);
            setLiveStressPct(pct);
            const emo = data.emotion ?? "neutral";
            setLiveEmotion(emo);
            if (data.action) setLiveAction(data.action);
            if (typeof data.face_ok === "boolean") setFaceOk(data.face_ok);
            if (typeof data.quality === "number") setQuality(Math.max(0, Math.min(1, data.quality)));
            samplesRef.current.push({ t: Date.now(), stress01: pct / 100, emotion: emo });
            if (typeof data.valence === "number" && typeof data.arousal === "number") {
              valenceSumRef.current += Math.max(0, Math.min(1, data.valence));
              arousalSumRef.current += Math.max(0, Math.min(1, data.arousal));
              visCountRef.current += 1;
            }
          }
          if (data.overlay) drawOverlay(data.overlay as any);
        } catch { }
      }
    );
    wsFramesRef.current = frames;

    const keys = connectWS(`${WS_BASE}/ws/keys`, () => { });
    wsKeysRef.current = keys;
    const kd = (e: KeyboardEvent) => {
      const now = Date.now();
      keyDownTimesRef.current.push(now);
      if (keys?.readyState === WebSocket.OPEN) keys.send(JSON.stringify({ t: now, type: "down", k: e.key }));
    };
    const ku = (e: KeyboardEvent) => {
      const now = Date.now();
      if (keys?.readyState === WebSocket.OPEN) keys.send(JSON.stringify({ t: now, type: "up", k: e.key }));
    };
    window.addEventListener("keydown", kd);
    window.addEventListener("keyup", ku);
    (wsKeysRef.current as any)._kd = kd;
    (wsKeysRef.current as any)._ku = ku;

    setWsState("streaming");
    renderLoop();
  }, [renderLoop, running]);

  useEffect(() => {
    const onUnload = () => { if (running && !stoppingRef.current) stopSession("manual"); };
    window.addEventListener("beforeunload", onUnload);
    return () => window.removeEventListener("beforeunload", onUnload);
  }, [running, stopSession]);

  useEffect(() => {
    return () => {
      try {
        if (wsKeysRef.current) {
          const kd = (wsKeysRef.current as any)._kd as (e: KeyboardEvent) => void;
          const ku = (wsKeysRef.current as any)._ku as (e: KeyboardEvent) => void;
          if (kd) window.removeEventListener("keydown", kd);
          if (ku) window.removeEventListener("keyup", ku);
        }
      } catch { }
      cleanup();
    };
  }, [cleanup]);

  const canStart =
    !running &&
    (wsState === "idle" || wsState === "disconnected" || wsState === "camera-error" || wsState === "ws-error");
  const canStop = running;

  return (
    <main className="p-6 max-w-2xl mx-auto">
      <ConsentModal />
      <h1 className="text-2xl font-semibold">Emotion Learner — Sesi 5 Menit</h1>
      <p className="text-sm text-gray-500">Status: {wsState}</p>

      <div className="mt-4 flex items-center gap-3">
        <button
          onClick={startSession}
          disabled={!canStart}
          className={`px-4 py-2 rounded-lg text-white ${canStart ? "bg-blue-600 hover:bg-blue-700" : "bg-gray-400 cursor-not-allowed"}`}
        >
          Start 5:00
        </button>
        <button
          onClick={() => stopSession("manual")}
          disabled={!canStop}
          className={`px-4 py-2 rounded-lg text-white ${canStop ? "bg-rose-600 hover:bg-rose-700" : "bg-gray-400 cursor-not-allowed"}`}
        >
          Stop
        </button>
        {running && <div className="ml-auto text-xl font-semibold tabular-nums">{fmtMMSS(timeLeft)}</div>}
      </div>

      <div className="mt-4">
        <div className="relative w-full overflow-hidden rounded-xl border">
          <video ref={videoRef} className="block w-full h-auto aspect-video bg-black" />
          <canvas ref={overlayRef} className="pointer-events-none absolute inset-0" aria-hidden />
          {running && (
            <span className="absolute left-2 top-2 rounded bg-red-600/80 px-2 py-0.5 text-xs font-semibold text-white">
              LIVE
            </span>
          )}
          {faceOk !== null && (
            <span className={`absolute right-2 top-2 rounded px-2 py-0.5 text-xs font-semibold ${faceOk ? "bg-emerald-600/80 text-white" : "bg-gray-600/80 text-white"}`}>
              {faceOk ? "Face: OK" : "Face: LOST"}{typeof quality === "number" ? ` • Q=${Math.round(quality * 100)}` : ""}
            </span>
          )}
        </div>
        <p className="mt-2 text-xs text-gray-500">Kamera 30fps di browser; analisis server ~15fps (≈66ms).</p>
      </div>

      <div className="mt-4 grid grid-cols-2 gap-4">
        <div className="p-4 rounded border">
          <div className="text-sm">Stress (Live)</div>
          <div className="text-3xl font-bold">{liveStressPct}%</div>
        </div>
        <div className="p-4 rounded border">
          <div className="text-sm">Ekspresi (Live)</div>
          <div className="mt-1 flex items-center gap-3">
            <div className="text-4xl" aria-label={`Aksi ${liveAction}`}>{actionIcon[liveAction]}</div>
            <div>
              <div className="text-xs text-gray-500">Aksi</div>
              <div className="text-base font-medium capitalize">{liveAction}</div>
              <div className="mt-1 text-xs text-gray-500">Emosi Dominan: <span className="capitalize">{liveEmotion}</span></div>
            </div>
          </div>
        </div>
      </div>

      {summary && (
        <div className="mt-6 rounded-xl border p-4">
          <h2 className="text-lg font-semibold">Ringkasan Sesi</h2>
          <div className="mt-2 grid grid-cols-2 gap-4">
            <div>
              <div className="text-sm text-gray-500">Rata-rata Stress</div>
              <div className="text-3xl font-bold">{summary.avgStressPct}%</div>
            </div>
            <div>
              <div className="text-sm text-gray-500">Emosi Dominan</div>
              <div className="text-3xl font-bold capitalize">{summary.dominantEmotion}</div>
            </div>
          </div>
          <div className="mt-2 text-xs text-gray-500">Sampel: {summary.sampleCount} · Durasi: {summary.durationSec}s</div>
          <div className="mt-4">
            <div className="text-sm font-medium">Saran untukmu</div>
            <ul className="mt-2 list-disc pl-5 space-y-1 text-sm">
              {summary.advice.map((a, i) => (<li key={i}>{a}</li>))}
            </ul>
          </div>
        </div>
      )}
    </main>
  );
}
