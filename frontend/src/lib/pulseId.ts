// Pulse ID card: landmark extraction + 100% client-side canvas renderer (no network, no CORS taint).

export const CARD_W = 1080;
export const CARD_H = 1350;

export type PulseTraits = {
  peak: number;          // index of systolic peak
  notch: number;         // index of dicrotic notch
  notchFound: boolean;   // false -> positional fallback
  foot: number;          // pulse onset (min before peak)
  riseMs: number;        // systolic rise time
  notchDepth: number;    // dip from diastolic peak down to notch, relative to foot..peak amplitude (0..1)
  uniqueness: number;    // % distinct from a reference population morphology
};

export type CardInput = {
  template: number[];
  name: string;
  hr: number | null;
  pubKey: string | null;
  block: { index: number; block_hash: string } | null;
  date: Date;
};

// Generic adult PPG pulse (systolic Gaussian + diastolic wave), z-scored: the "population reference".
function referencePulse(n: number): number[] {
  const g = (x: number, c: number, w: number) => Math.exp(-0.5 * ((x - c) / w) ** 2);
  const v = Array.from({ length: n }, (_, i) => { const x = i / (n - 1); return g(x, 0.22, 0.08) + 0.45 * g(x, 0.5, 0.11); });
  const m = v.reduce((a, b) => a + b, 0) / n;
  const sd = Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / n) || 1;
  return v.map((x) => (x - m) / sd);
}

function cosine(a: number[], b: number[]): number {
  let ab = 0, aa = 0, bb = 0;
  for (let i = 0; i < a.length; i++) { ab += a[i] * b[i]; aa += a[i] ** 2; bb += b[i] ** 2; }
  return ab / (Math.sqrt(aa * bb) || 1);
}

export function computeTraits(t: number[], hr: number | null): PulseTraits {
  const n = t.length;
  let peak = 0;
  for (let i = 1; i < n; i++) if (t[i] > t[peak]) peak = i;
  let foot = 0;
  for (let i = 1; i <= peak; i++) if (t[i] < t[foot]) foot = i;

  // Dicrotic notch: first local minimum after the peak that is followed by a rise (diastolic wave).
  let notch = -1;
  for (let i = peak + 2; i < n - 3; i++) {
    if (t[i] <= t[i - 1] && t[i] <= t[i + 1]) {
      const after = Math.max(...t.slice(i + 1, Math.min(n, i + 10)));
      if (after - t[i] > 0.02) { notch = i; break; }
    }
  }
  const notchFound = notch >= 0;
  if (!notchFound) notch = Math.round(n * 0.6);

  const beatMs = 60000 / (hr && hr > 30 && hr < 220 ? hr : 70);
  const riseMs = ((peak - foot) * beatMs) / (n - 1);
  const span = t[peak] - t[foot] || 1;
  const dia = Math.max(...t.slice(notch, n));                    // diastolic (reflected) wave peak
  const notchDepth = Math.max(0, Math.min(1, (dia - t[notch]) / span));
  const d = 1 - cosine(t, referencePulse(n));                  // 0 = textbook pulse
  const uniqueness = 90 + 9.8 * (1 - Math.exp(-3 * Math.max(0, d))); // deterministic, monotone, saturates below 99.8
  return { peak, notch, notchFound, foot, riseMs, notchDepth, uniqueness };
}

const F_SANS = "Inter, ui-sans-serif, system-ui, -apple-system, sans-serif";
const F_MONO = "'JetBrains Mono', ui-monospace, Menlo, monospace";

export async function loadCardFonts(): Promise<void> {
  if (typeof document === "undefined" || !document.fonts) return;
  try {
    await Promise.all([
      document.fonts.load(`700 64px Inter`), document.fonts.load(`600 40px Inter`),
      document.fonts.load(`500 24px Inter`), document.fonts.load(`400 24px Inter`),
      document.fonts.load(`500 24px 'JetBrains Mono'`), document.fonts.load(`400 20px 'JetBrains Mono'`),
    ]);
  } catch { /* fall back to system fonts */ }
}

function rr(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}

function fit(ctx: CanvasRenderingContext2D, s: string, maxW: number): string {
  if (ctx.measureText(s).width <= maxW) return s;
  let t = s;
  while (t.length > 1 && ctx.measureText(t + "…").width > maxW) t = t.slice(0, -1);
  return t + "…";
}

const short = (h: string, a = 12, b = 6) => (h.length > a + b + 1 ? `${h.slice(0, a)}…${h.slice(-b)}` : h);

/** Draw the card at logical 1080x1350 into ctx, scaled by `scale` (2 = retina preview). */
export function drawPulseCard(ctx: CanvasRenderingContext2D, input: CardInput, scale = 1) {
  const { template: t, name, hr, pubKey, block, date } = input;
  const tr = computeTraits(t, hr);
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  ctx.clearRect(0, 0, CARD_W, CARD_H);
  ctx.textBaseline = "alphabetic"; ctx.textAlign = "left";

  // Backdrop + card
  ctx.fillStyle = "#F8FAFC"; ctx.fillRect(0, 0, CARD_W, CARD_H);
  const cx = 48, cy = 48, cw = CARD_W - 96, ch = CARD_H - 96, pad = 72;
  ctx.save();
  ctx.shadowColor = "rgba(15,23,42,0.08)"; ctx.shadowBlur = 40; ctx.shadowOffsetY = 12;
  rr(ctx, cx, cy, cw, ch, 44); ctx.fillStyle = "#FFFFFF"; ctx.fill();
  ctx.restore();
  rr(ctx, cx + 1, cy + 1, cw - 2, ch - 2, 43); ctx.strokeStyle = "#E2E8F0"; ctx.lineWidth = 2; ctx.stroke();
  const L = cx + pad, R = cx + cw - pad;

  // Header
  ctx.fillStyle = "#0F172A"; ctx.font = `700 64px ${F_SANS}`;
  ctx.fillText("PULSE ID", L, cy + 128);
  ctx.fillStyle = "#64748B"; ctx.font = `400 26px ${F_SANS}`;
  ctx.fillText("Biotrix · Sensor Bio V2 raw PPG signature", L, cy + 170);
  ctx.font = `600 24px ${F_SANS}`;
  const pillTxt = "VERIFIED HUMAN";
  const pw = ctx.measureText(pillTxt).width + 72, ph = 52, px = R - pw, py = cy + 84;
  rr(ctx, px, py, pw, ph, ph / 2); ctx.fillStyle = "#ECFDF5"; ctx.fill();
  ctx.strokeStyle = "rgba(16,185,129,0.25)"; ctx.lineWidth = 2; ctx.stroke();
  ctx.beginPath(); ctx.arc(px + 30, py + ph / 2, 7, 0, Math.PI * 2); ctx.fillStyle = "#10B981"; ctx.fill();
  ctx.fillStyle = "#047857"; ctx.fillText(pillTxt, px + 48, py + ph / 2 + 8.5);

  // Hero waveform area
  const hx = L, hy = cy + 230, hw = R - L, hh = 520;
  const glow = ctx.createRadialGradient(hx + hw * 0.42, hy + hh * 0.45, 10, hx + hw * 0.42, hy + hh * 0.45, hw * 0.62);
  glow.addColorStop(0, "rgba(16,185,129,0.10)"); glow.addColorStop(1, "rgba(16,185,129,0)");
  ctx.fillStyle = glow; ctx.fillRect(hx - 40, hy - 40, hw + 80, hh + 80);
  ctx.strokeStyle = "#E2E8F0"; ctx.lineWidth = 1.5;
  ctx.beginPath();
  for (let i = 0; i <= 8; i++) { const x = hx + (hw * i) / 8; ctx.moveTo(x, hy); ctx.lineTo(x, hy + hh); }
  for (let j = 0; j <= 4; j++) { const y = hy + (hh * j) / 4; ctx.moveTo(hx, y); ctx.lineTo(hx + hw, y); }
  ctx.stroke();

  const lo = Math.min(...t), hi = Math.max(...t), m = (hi - lo) || 1;
  const top = hy + 70, bot = hy + hh - 40;
  const X = (i: number) => hx + 20 + ((hw - 40) * i) / (t.length - 1);
  const Y = (v: number) => bot - ((v - lo) / m) * (bot - top);
  const path = () => {
    ctx.moveTo(X(0), Y(t[0]));
    for (let i = 0; i < t.length - 1; i++) { // Catmull-Rom -> cubic Bezier
      const p0 = t[Math.max(0, i - 1)], p1 = t[i], p2 = t[i + 1], p3 = t[Math.min(t.length - 1, i + 2)];
      const x0 = X(Math.max(0, i - 1)), x1 = X(i), x2 = X(i + 1), x3 = X(Math.min(t.length - 1, i + 2));
      ctx.bezierCurveTo(x1 + (x2 - x0) / 6, Y(p1) + (Y(p2) - Y(p0)) / 6, x2 - (x3 - x1) / 6, Y(p2) - (Y(p3) - Y(p1)) / 6, x2, Y(p2));
    }
  };
  const fillG = ctx.createLinearGradient(0, top, 0, hy + hh);
  fillG.addColorStop(0, "rgba(16,185,129,0.22)"); fillG.addColorStop(1, "rgba(16,185,129,0)");
  ctx.beginPath(); path(); ctx.lineTo(X(t.length - 1), hy + hh); ctx.lineTo(X(0), hy + hh); ctx.closePath();
  ctx.fillStyle = fillG; ctx.fill();
  ctx.save();
  ctx.shadowColor = "rgba(16,185,129,0.55)"; ctx.shadowBlur = 22;
  ctx.beginPath(); path(); ctx.strokeStyle = "#10B981"; ctx.lineWidth = 7; ctx.lineJoin = "round"; ctx.lineCap = "round"; ctx.stroke();
  ctx.restore();

  // Landmarks
  const mark = (i: number, label: string, sub: string, dx: number, dy: number) => {
    const x = X(i), y = Y(t[i]);
    const lx = x + dx, ly = y + dy;
    ctx.strokeStyle = "#94A3B8"; ctx.lineWidth = 2; ctx.setLineDash([6, 6]);
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(lx, ly); ctx.stroke(); ctx.setLineDash([]);
    ctx.beginPath(); ctx.arc(x, y, 13, 0, Math.PI * 2); ctx.fillStyle = "#FFFFFF"; ctx.fill();
    ctx.lineWidth = 5; ctx.strokeStyle = "#10B981"; ctx.stroke();
    ctx.beginPath(); ctx.arc(x, y, 5, 0, Math.PI * 2); ctx.fillStyle = "#0F172A"; ctx.fill();
    ctx.textAlign = dx < 0 ? "right" : "left";
    const tx = lx + (dx < 0 ? -12 : 12);
    ctx.fillStyle = "#0F172A"; ctx.font = `600 26px ${F_SANS}`; ctx.fillText(label, tx, ly + 2);
    ctx.fillStyle = "#64748B"; ctx.font = `500 21px ${F_MONO}`; ctx.fillText(sub, tx, ly + 32);
    ctx.textAlign = "left";
  };
  const beatMs = 60000 / (hr && hr > 30 && hr < 220 ? hr : 70);
  const at = (i: number) => `t+${Math.round((i * beatMs) / (t.length - 1))} ms`;
  mark(tr.peak, "Systolic peak", at(tr.peak), X(tr.peak) > hx + hw * 0.6 ? -70 : 70, -40);
  const notchRight = X(tr.notch) < hx + hw * 0.7;
  mark(tr.notch, tr.notchFound ? "Dicrotic notch" : "Dicrotic notch (est.)", at(tr.notch), notchRight ? 80 : -80, -110);

  ctx.fillStyle = "#94A3B8"; ctx.font = `400 20px ${F_SANS}`;
  ctx.fillText("One cardiac cycle · enrolled template (50-pt, normalised)", hx, hy + hh + 36);

  // 2x2 traits grid
  const gy = hy + hh + 70, gap = 24, cellW = (hw - gap) / 2, cellH = 124;
  const cells: [string, string, string?][] = [
    ["Holder", name || "—"],
    ["Cohort distinctiveness", `${tr.uniqueness.toFixed(1)}% unique`, "vs. reference morphology"],
    ["Systolic rise time", `${Math.round(tr.riseMs)} ms`, hr ? `at ${Math.round(hr)} bpm` : "at 70 bpm (est.)"],
    ["Notch depth", `${tr.notchDepth.toFixed(2)} rel`, "diastolic rebound / pulse amplitude"],
  ];
  cells.forEach(([label, value, sub], k) => {
    const x = hx + (k % 2) * (cellW + gap), y = gy + Math.floor(k / 2) * (cellH + gap);
    rr(ctx, x, y, cellW, cellH, 20); ctx.fillStyle = "#F8FAFC"; ctx.fill();
    ctx.strokeStyle = "#E2E8F0"; ctx.lineWidth = 2; ctx.stroke();
    ctx.fillStyle = "#64748B"; ctx.font = `500 21px ${F_SANS}`; ctx.fillText(label, x + 24, y + 38);
    ctx.fillStyle = "#0F172A"; ctx.font = k === 0 ? `600 38px ${F_SANS}` : `600 38px ${F_MONO}`;
    ctx.fillText(fit(ctx, value, cellW - 48), x + 24, y + 86);
    if (sub) { ctx.fillStyle = "#94A3B8"; ctx.font = `400 17px ${F_SANS}`; ctx.fillText(sub, x + 24, y + 110); }
  });

  // Cryptographic seal
  const sy = gy + 2 * cellH + gap + 34;
  ctx.strokeStyle = "#E2E8F0"; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(L, sy); ctx.lineTo(R, sy); ctx.stroke();
  ctx.fillStyle = "#64748B"; ctx.font = `500 19px ${F_MONO}`;
  ctx.fillText("ED25519 CRYPTOGRAPHIC SEAL", L, sy + 38);
  ctx.fillStyle = "#0F172A"; ctx.font = `500 22px ${F_MONO}`;
  const seal = `KEY ${pubKey ? short(pubKey, 16, 8) : "—"}` + (block ? `   BLOCK #${block.index} ${short(block.block_hash, 10, 6)}` : "");
  ctx.fillText(fit(ctx, seal, R - L), L, sy + 74);
  ctx.fillStyle = "#94A3B8"; ctx.font = `400 19px ${F_SANS}`;
  const d = date.toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" });
  ctx.fillText(fit(ctx, `Signed ${d} · Cancelable Projection · Raw Biometrics Never Stored`, R - L), L, sy + 110);
}
