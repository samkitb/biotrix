"use client";
import { useEffect, useRef, type MutableRefObject } from "react";
import { C, lerp, mix, RGB_CRIMSON, RGB_CYAN } from "@/lib/colors";
import type { Frame } from "@/lib/types";

const N = 50;
const WAVE_N = 250;

// Catmull-Rom upsample of a 50pt curve to smooth points.
function smooth(a: number[], per = 4): number[] {
  const out: number[] = [];
  for (let i = 0; i < a.length - 1; i++) {
    const p0 = a[Math.max(0, i - 1)], p1 = a[i], p2 = a[i + 1], p3 = a[Math.min(a.length - 1, i + 2)];
    for (let k = 0; k < per; k++) {
      const t = k / per, t2 = t * t, t3 = t2 * t;
      out.push(0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3));
    }
  }
  out.push(a[a.length - 1]);
  return out;
}

export function PulseGhost({ frameRef, templateRef }: { frameRef: MutableRefObject<Frame | null>; templateRef: MutableRefObject<number[] | null> }) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const wrap = wrapRef.current, canvas = canvasRef.current;
    if (!wrap || !canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    let W = 0, H = 0, dpr = 1, raf = 0;
    const resize = () => {
      dpr = window.devicePixelRatio || 1;
      W = wrap.clientWidth; H = wrap.clientHeight;
      canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
      canvas.style.width = W + "px"; canvas.style.height = H + "px";
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(wrap);

    const liveCur = new Array<number>(N).fill(0);
    const tplCur = new Array<number>(N).fill(0);
    let haveLive = false, haveTpl = false;
    let confCur = 0;
    let lastFrame: Frame | null = null;
    let arrival = performance.now();
    const buf: number[] = [];
    let prevTs = 0;

    const draw = (now: number) => {
      raf = requestAnimationFrame(draw);
      const f = frameRef.current;
      if (f && f !== lastFrame) {
        lastFrame = f; arrival = now;
        if (f.timestamp_ms !== prevTs) {
          if (f.waveform.length) {
            if (buf.length === 0) buf.push(...f.waveform);
            else buf.push(...f.waveform.slice(-50));
            if (buf.length > 600) buf.splice(0, buf.length - 600);
          } else buf.length = 0;
          prevTs = f.timestamp_ms;
        }
      }
      const live = f?.live_beat ?? null;
      const tpl = templateRef.current;
      if (live && live.length === N) {
        if (!haveLive) { for (let i = 0; i < N; i++) liveCur[i] = live[i]; haveLive = true; }
        else for (let i = 0; i < N; i++) liveCur[i] = lerp(liveCur[i], live[i], 0.12);
      } else haveLive = false;
      if (tpl && tpl.length === N) {
        if (!haveTpl) { for (let i = 0; i < N; i++) tplCur[i] = tpl[i]; haveTpl = true; }
        else for (let i = 0; i < N; i++) tplCur[i] = lerp(tplCur[i], tpl[i], 0.12);
      } else haveTpl = false;
      confCur = lerp(confCur, f?.confidence ?? 0, 0.08);

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, W, H);
      const waveH = Math.max(56, H * 0.22);
      const topH = H - waveH - 8;
      const padX = 28, padT = 18;

      // grid
      ctx.strokeStyle = "rgba(255,255,255,0.035)"; ctx.lineWidth = 1;
      ctx.beginPath();
      for (let x = padX; x <= W - padX; x += (W - 2 * padX) / 10) { ctx.moveTo(x, padT); ctx.lineTo(x, topH); }
      for (let i = 0; i <= 4; i++) { const y = padT + ((topH - padT) * i) / 4; ctx.moveTo(padX, y); ctx.lineTo(W - padX, y); }
      ctx.stroke();

      const yMin = -2.4, yMax = 3.2;
      const X = (i: number, len: number) => padX + ((W - 2 * padX) * i) / (len - 1);
      const Y = (v: number) => padT + (1 - (Math.max(yMin, Math.min(yMax, v)) - yMin) / (yMax - yMin)) * (topH - padT);

      const status = f?.status;
      const divergence = haveTpl && f?.confidence != null ? 1 - Math.max(0, Math.min(100, confCur)) / 100 : 0;
      const liveColor = status === "UNVERIFIED_WEARER" ? C.crimson : status === "MOTION_GATED" ? C.amber : "#E8FDFF";

      if (haveTpl) {
        const s = smooth(tplCur);
        // fill between
        if (haveLive) {
          const l = smooth(liveCur);
          for (let i = 0; i < s.length - 1; i++) {
            const d = Math.min(1, Math.abs(l[i] - s[i]) / 1.5);
            ctx.fillStyle = mix(RGB_CYAN, RGB_CRIMSON, 0.65 * divergence + 0.35 * d);
            ctx.globalAlpha = 0.28;
            ctx.beginPath();
            ctx.moveTo(X(i, s.length), Y(s[i])); ctx.lineTo(X(i + 1, s.length), Y(s[i + 1]));
            ctx.lineTo(X(i + 1, s.length), Y(l[i + 1])); ctx.lineTo(X(i, s.length), Y(l[i]));
            ctx.closePath(); ctx.fill();
          }
          ctx.globalAlpha = 1;
        }
        // ghost silhouette
        ctx.save();
        ctx.shadowColor = C.cyan; ctx.shadowBlur = 24;
        ctx.beginPath();
        s.forEach((v, i) => (i ? ctx.lineTo(X(i, s.length), Y(v)) : ctx.moveTo(X(i, s.length), Y(v))));
        ctx.strokeStyle = "rgba(0,240,255,0.55)"; ctx.lineWidth = 5; ctx.stroke();
        ctx.lineTo(X(s.length - 1, s.length), Y(yMin)); ctx.lineTo(X(0, s.length), Y(yMin)); ctx.closePath();
        ctx.fillStyle = "rgba(0,240,255,0.06)"; ctx.fill();
        ctx.restore();
      }

      if (haveLive) {
        const l = smooth(liveCur);
        ctx.save();
        ctx.shadowColor = liveColor; ctx.shadowBlur = 10;
        ctx.beginPath();
        l.forEach((v, i) => (i ? ctx.lineTo(X(i, l.length), Y(v)) : ctx.moveTo(X(i, l.length), Y(v))));
        ctx.strokeStyle = liveColor; ctx.lineWidth = 2; ctx.lineJoin = "round"; ctx.stroke();
        ctx.restore();
      }

      // labels
      ctx.font = "10px 'JetBrains Mono', monospace"; ctx.textBaseline = "top";
      ctx.fillStyle = "rgba(0,240,255,0.7)";
      if (haveTpl) ctx.fillText("◼ ENROLLED TEMPLATE (GHOST)", padX, 4);
      ctx.fillStyle = liveColor; ctx.globalAlpha = 0.9;
      if (haveLive) ctx.fillText("━ LIVE BEAT", padX + 220, 4);
      ctx.globalAlpha = 1;

      // empty-state prompts
      ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.font = "12px 'JetBrains Mono', monospace";
      if (!haveLive) {
        ctx.fillStyle = "rgba(160,170,185,0.7)";
        const msg = !f ? "AWAITING SIGNAL…" : status === "NO_PULSE" ? "NO PULSE DETECTED" : "ACQUIRING SIGNAL…";
        ctx.fillText(msg, W / 2, (padT + topH) / 2);
      } else if (!haveTpl) {
        ctx.fillStyle = "rgba(0,240,255,0.85)";
        ctx.fillText("Enroll the wearer to lock a template", W / 2, padT + 22);
      }
      ctx.textAlign = "left";

      // waveform strip
      const wy0 = H - waveH, wy1 = H - 4;
      ctx.fillStyle = "rgba(255,255,255,0.02)"; ctx.fillRect(padX, wy0, W - 2 * padX, wy1 - wy0);
      ctx.fillStyle = "rgba(160,170,185,0.6)"; ctx.textBaseline = "top";
      ctx.font = "9px 'JetBrains Mono', monospace";
      ctx.fillText("RAW PPG · FILTERED · 5 s", padX + 6, wy0 + 4);
      if (buf.length >= WAVE_N) {
        const p = Math.min(1, (now - arrival) / 1000);
        const endF = buf.length - 50 * (1 - p); // fractional end index
        const start = endF - WAVE_N;
        ctx.save();
        ctx.beginPath(); ctx.rect(padX, wy0, W - 2 * padX, wy1 - wy0); ctx.clip();
        ctx.beginPath();
        let first = true;
        for (let k = Math.floor(start); k <= Math.ceil(endF); k++) {
          if (k < 0 || k >= buf.length) continue;
          const x = padX + ((k - start) / WAVE_N) * (W - 2 * padX);
          const y = wy0 + 14 + (1 - (buf[k] + 1) / 2) * (wy1 - wy0 - 20);
          if (first) { ctx.moveTo(x, y); first = false; } else ctx.lineTo(x, y);
        }
        ctx.strokeStyle = status === "MOTION_GATED" ? C.amber : "rgba(0,240,255,0.75)";
        ctx.shadowColor = ctx.strokeStyle as string; ctx.shadowBlur = 6; ctx.lineWidth = 1.25; ctx.stroke();
        ctx.restore();
      }
    };
    raf = requestAnimationFrame(draw);
    return () => { cancelAnimationFrame(raf); ro.disconnect(); };
  }, [frameRef, templateRef]);

  return (
    <div ref={wrapRef} className="relative h-[360px] w-full overflow-hidden">
      <canvas ref={canvasRef} className="absolute inset-0" />
    </div>
  );
}
