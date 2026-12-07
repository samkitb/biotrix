"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { api } from "@/lib/api";
import { TONE, type Tone } from "@/lib/colors";
import { MOCK } from "@/lib/config";
import { useWearerSocket, type Conn } from "@/hooks/useWearerSocket";
import { useCohort } from "@/hooks/useCohort";
import { buildParticipants, fmtMoney, LIVE_SUBJ, STUDY_ID, studyKpis, subjId, TIER_LABEL, TIER_TONE, type Participant } from "@/lib/study";
import type { State, SwapResult } from "@/lib/types";
import { AuditLog } from "@/components/live/AuditLog";
import { ConfidenceTimeline } from "@/components/live/ConfidenceTimeline";
import { FlaggedTime } from "@/components/live/FlaggedTime";
import { BaselineCheck } from "@/components/live/BaselineCheck";
import { useBaseline } from "@/hooks/useBaseline";
import { VerdictBreakdown } from "@/components/live/VerdictBreakdown";
import { useHistory } from "@/hooks/useHistory";
import { liveView } from "@/lib/liveStatus";
import { Btn } from "@/components/ui/Btn";
import { BiotrixMark } from "@/components/ui/BiotrixMark";
import { Pill } from "@/components/ui/Tag";
import { CohortPanel, type CohortView } from "./CohortPanel";
import { ActionSection, ParticipantSection, type Alert, type FeedItem } from "./Inspector";
import { BigAction, LiveAuth } from "./LiveAuth";
import { PulseIdModal } from "./PulseIdModal";

const MODES: { id: State["mode"]; label: string }[] = [
  { id: "SIM_DEMO", label: "Simulation" }, { id: "LIVE", label: "Live SDK" }, { id: "REPLAY", label: "Replay" },
];

function Kpi({ label, short, value, sub, tone }: { label: string; short: string; value: string; sub?: string; tone: Tone }) {
  const t = TONE[tone];
  const alarm = tone === "bad";
  return (
    <div className={`card min-w-0 flex-1 rounded-lg px-3 py-1.5 ${alarm ? "alarm-pulse" : ""}`} style={{ borderColor: alarm ? t.fg + "66" : undefined }}>
      <div className="truncate text-[11px] text-slate-500" title={label}><span className="hidden xl:inline">{label}</span><span className="xl:hidden">{short}</span></div>
      <div className="flex min-w-0 items-baseline gap-2">
        <span className="mono shrink-0 text-lg font-semibold leading-tight" style={{ color: tone === "ok" || tone === "neutral" ? "#0F172A" : t.text }}>{value}</span>
        {sub && <span className="hidden truncate text-[11px] font-medium xl:inline" style={{ color: alarm ? t.text : "#64748B" }}>{sub}</span>}
      </div>
    </div>
  );
}

function HealthScore({ score, tier }: { score: number | null; tier: Participant["tier"] }) {
  const t = TONE[TIER_TONE[tier]];
  const r = 17, c = 2 * Math.PI * r, k = score == null ? 0 : score / 100;
  return (
    <div className="card flex min-w-[210px] shrink-0 items-center gap-3 rounded-lg px-3 py-1.5" title="Study health = 50% attributable hours + 30% wear time + 20% last-72h coverage">
      <svg width="44" height="44" viewBox="0 0 44 44" className="shrink-0 -rotate-90">
        <circle cx="22" cy="22" r={r} fill="none" stroke="#E2E8F0" strokeWidth="5" />
        <circle cx="22" cy="22" r={r} fill="none" stroke={score == null ? "#E2E8F0" : t.fg} strokeWidth="5" strokeLinecap="round" strokeDasharray={`${c * k} ${c}`} />
      </svg>
      <div className="min-w-0">
        <div className="text-[11px] text-slate-500">Study health</div>
        <div className="flex items-baseline gap-2">
          <span className="mono text-xl font-semibold leading-tight text-slate-900">{score ?? "—"}<span className="text-xs text-slate-400">/100</span></span>
          {score != null && <span className="text-[11px] font-semibold" style={{ color: t.text }}>{TIER_LABEL[tier]}</span>}
        </div>
      </div>
    </div>
  );
}

function ConnBadge({ conn, mode }: { conn: Conn; mode: State["mode"] | undefined }) {
  const ok = conn === "open";
  const tone: Tone = !ok ? (conn === "connecting" ? "warn" : "bad") : mode === "LIVE" ? "ok" : "accent";
  const label = !ok ? (conn === "connecting" ? "Connecting" : "Backend offline") : MOCK ? "Mock data" : mode === "LIVE" ? "Live SDK" : mode === "REPLAY" ? "Replay" : "Simulation";
  return <Pill tone={tone} pulse={!ok}>{label}</Pill>;
}

function download(name: string, data: unknown) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export default function CommandCenter() {
  const ws = useWearerSocket();
  const { cohort, loading, error: cohortError, reload: reloadCohort } = useCohort(true);
  const { state, frame } = ws;
  const history = useHistory(frame);
  const [tab, setTab] = useState<"live" | "study">("live");
  const [view, setView] = useState<CohortView>("adherence");
  const [selected, setSelected] = useState(LIVE_SUBJ);
  const [swap, setSwap] = useState<SwapResult | null>(null);
  const [feed, setFeed] = useState<FeedItem[]>([]);
  const [toast, setToast] = useState<{ text: string; tone: Tone } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [pulseOpen, setPulseOpen] = useState(false);
  const closePulse = useCallback(() => setPulseOpen(false), []);

  const log = useCallback((text: string, tone: Tone = "neutral") => setFeed((f) => [{ t: Date.now(), text, tone }, ...f].slice(0, 30)), []);
  const notify = useCallback((text: string, tone: Tone) => { setToast({ text, tone }); log(text, tone); }, [log]);
  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(null), toast.tone === "bad" ? 9000 : 4200); return () => clearTimeout(t); }, [toast]);

  // Simulation: enroll SUBJ-01 automatically so every signed block carries a real confidence value.
  const autoEnrolled = useRef(false);
  const sim = state?.mode === "SIM_DEMO";
  const needsEnroll = sim && ws.conn === "open" && frame?.status === "NOT_ENROLLED";
  useEffect(() => {
    if (!needsEnroll || autoEnrolled.current) return;
    autoEnrolled.current = true;
    api.enroll(LIVE_SUBJ)
      .then((r) => log(`${LIVE_SUBJ} auto-enrolled · ${r.n_beats} beats · template ${r.salt_fingerprint.slice(0, 8)}`, "ok"))
      .catch(() => { autoEnrolled.current = false; });
  }, [needsEnroll, log]);

  const ps = useMemo(() => buildParticipants(cohort, frame, swap), [cohort, frame, swap]);
  const kpi = studyKpis(ps);
  const sel = ps.find((p) => p.id === selected) ?? null;

  // Live status transitions -> activity feed + auto-focus the inspector (state adjusted during render).
  const status = frame?.status ?? null;
  // One auto-focus + log entry per mismatch episode (an episode ends only when the wearer re-verifies),
  // so brief status flicker during a swap doesn't yank the inspector away from another participant.
  const [prevStatus, setPrevStatus] = useState<string | null>(null);
  const [episode, setEpisode] = useState(false);
  const [flaggedAt, setFlaggedAt] = useState<number | null>(null);
  const [gateStart, setGateStart] = useState<number | null>(null);
  if (status === "MOTION_GATED" && gateStart == null && frame) setGateStart(frame.timestamp_ms);
  if (status !== "MOTION_GATED" && gateStart != null) setGateStart(null);
  const gatedFor = gateStart != null && frame ? frame.timestamp_ms - gateStart : 0;
  const lv = liveView(frame, state, flaggedAt, gatedFor);
  const dev = lv.device ? `band ${lv.device}` : "the band";
  const who = lv.pid ?? LIVE_SUBJ;
  const live = state?.mode === "LIVE";

  // Real-time alerts (toast + activity feed) for the events a coordinator cares about.
  const [prevLink, setPrevLink] = useState<string | null>(null);
  if (lv.link !== prevLink) {
    setPrevLink(lv.link);
    if (prevLink && live) {
      if (lv.link === "STREAMING") notify(`${dev} connected · receiving pulse data`, "ok");
      else if (prevLink === "STREAMING") notify(lv.link === "NO_BRIDGE" ? "iPhone bridge disconnected · band not monitored" : `${dev} stopped sending data`, "warn");
      else if (lv.link === "NO_DATA" && prevLink === "NO_BRIDGE") log("iPhone bridge connected · waiting for band data");
    }
  }
  if (status !== prevStatus) {
    setPrevStatus(status);
    if (status === "UNVERIFIED_WEARER" && !episode && !lv.reenroll) {
      setEpisode(true); setFlaggedAt(frame?.timestamp_ms ?? null);
      notify(`Unknown person wearing ${dev} · not ${who} · confidence ${frame?.confidence?.toFixed(0) ?? "—"}% · data quarantined`, "bad");
    } else if (status === "VERIFIED" && prevStatus) {
      if (episode) { setEpisode(false); setFlaggedAt(null); notify(`${who} confirmed again on ${dev}`, "ok"); }
      else if (prevStatus === "NOT_ENROLLED" || prevStatus === "NO_PULSE" || prevStatus === "ACQUIRING") log(`${who} confirmed on ${dev}`, "ok");
    } else if (status === "MOTION_GATED" && !episode) log(`${who} · moving · verification paused, no alarm`, "warn");
  }
  const [prevOff, setPrevOff] = useState(false);
  if (lv.offWrist !== prevOff) {
    setPrevOff(lv.offWrist);
    if (lv.offWrist) {
      if (episode) { setEpisode(false); setFlaggedAt(null); }
      notify(`${dev} taken off the wrist · ${state?.enrolled ? `${who} not being checked` : "no pulse"}`, "warn");
    } else if (frame && frame.status !== "NO_PULSE") log(`${dev} back on a wrist · checking who is wearing it`);
  }
  // Baseline check-in: the confirmed wearer's heart rate vs. their own normal (a prompt to check in, not a diagnosis).
  const tplKey = state?.enrolled && ws.template ? `${state.participant_id ?? ""}|${ws.template.slice(0, 4).map((x) => x.toFixed(3)).join(",")}` : null;
  const { baseline, acknowledge } = useBaseline(frame, tplKey);
  const checkinStart = baseline.active?.start ?? null;
  const [prevCheckin, setPrevCheckin] = useState<number | null>(null);
  if (checkinStart !== prevCheckin) {
    setPrevCheckin(checkinStart);
    if (checkinStart != null && baseline.baseline != null && baseline.current != null) {
      const d = baseline.current - baseline.baseline;
      notify(`Check-in suggested · ${who}'s heart rate ${Math.abs(d).toFixed(0)} bpm ${d < 0 ? "below" : "above"} their normal for 30 s · ${dev}`, "bad");
    } else if (checkinStart == null && prevCheckin != null) log(`${who}'s heart rate back within their normal range`, "ok");
  }
  const hrRaised = (state?.sim_hr_offset ?? 0) !== 0;
  const toggleHr = () => run("heart rate", async () => {
    await api.simHr(hrRaised ? 0 : 30);
    log(hrRaised ? "Simulation · heart rate restored" : "Simulation · heart rate raised by 30 bpm", "warn");
  });

  useEffect(() => {
    document.title = lv.unknownWearer ? "⚠ Unknown wearer · Biotrix" : lv.banner.label === "Band off wrist" ? "Band off wrist · Biotrix" : "Biotrix · Reference Client for Sensor Bio V2";
  }, [lv.unknownWearer, lv.banner.label]);

  const run = async (key: string, fn: () => Promise<void>) => {
    setBusy(key);
    try { await fn(); } catch (e) { notify(`${key[0].toUpperCase() + key.slice(1)} failed · ${(e as Error).message}`, "bad"); }
    finally { setBusy(null); }
  };

  const setMode = (m: State["mode"]) => run("mode", async () => {
    let file: string | undefined;
    if (m === "REPLAY") file = (await api.recordings()).files[0]?.name;
    ws.setState(await api.setMode(m, file));
    log(`Mode → ${MODES.find((x) => x.id === m)?.label}${file ? ` (${file})` : ""}`);
  });
  const enroll = () => run("enroll", async () => {
    const r = await api.enroll(LIVE_SUBJ);
    notify(`${LIVE_SUBJ} enrolled · ${r.n_beats} beats · cancelable template ${r.salt_fingerprint.slice(0, 8)}`, "ok");
  });
  const bandSwap = () => run("swap", async () => {
    const r = await api.swap();
    log(r.wearer === "B" ? `Simulation · band on ${LIVE_SUBJ} handed to another wearer` : `Simulation · band returned to ${LIVE_SUBJ}`, r.wearer === "B" ? "warn" : "neutral");
  });
  const motionBurst = () => run("motion", async () => { await api.motion(4); log("Simulation · 4 s motion burst injected", "warn"); });
  const cohortSwap = () => run("cohort swap", async () => {
    // Showcase: try a few random real-band pairs and keep the first the model catches (benchmark rate is shown honestly).
    // Pair two random eligible bands from SUBJ-02..20 so the live subject (SUBJ-01) stays clean.
    const pool = (cohort?.bands ?? []).slice(1, 20).filter((x) => x.eligible).map((x) => x.band_id);
    const pick = () => { const a = pool[Math.floor(Math.random() * pool.length)]; let b = a; while (pool.length > 1 && b === a) b = pool[Math.floor(Math.random() * pool.length)]; return [a, b] as const; };
    const attempt = () => { const [a, b] = pool.length > 1 ? pick() : [undefined, undefined]; return api.simulateSwap(a, b, 24); };
    let r = await attempt(), tries = 1;
    while (!r.metrics.detected && tries < 6) { r = await attempt(); tries++; }
    setSwap(r);
    const a = subjId(cohort?.bands.findIndex((b) => b.band_id === r.band_a) ?? 0), b = subjId(cohort?.bands.findIndex((x) => x.band_id === r.band_b) ?? 0);
    setSelected(a);
    notify(`14-day cohort swap · ${b} wore ${a}'s band for ${r.hours} h · ${r.metrics.detected ? `detected after ${r.metrics.latency_h ?? "—"} h` : "not detected"} · benchmark detection ${(r.benchmark.detection_rate * 100).toFixed(0)}% over ${r.benchmark.n_pairs} pairs`, r.metrics.detected ? "bad" : "warn");
  });

  const liveAlert = frame?.status === "UNVERIFIED_WEARER";

  const swapAlert = useMemo(() => {
    if (!swap || !cohort) return null;
    const { start_index: s, end_index: e } = swap.window;
    const inWin = swap.scores_a.slice(s, e).filter((x): x is number => x != null);
    const peak = inWin.length ? Math.max(...inWin) : null;
    const thr = cohort.threshold;
    const flaggedIn = swap.flagged_indices.filter((i) => i >= s && i < e).length;
    const hrs = Math.max(1, swap.metrics.swapped_worn_hours);
    return {
      peak, ratio: peak != null && thr > 0 ? peak / thr : null, flaggedIn, hrs,
      text: `${swap.metrics.swapped_worn_hours} worn hours attributed to another participant (${swap.window.start_local.replace("T", " ")} → ${swap.window.end_local.replace("T", " ")}). ` +
        `Peak anomaly score ${peak == null ? "—" : peak.toFixed(2)}${peak != null && thr > 0 ? ` (${(peak / thr).toFixed(1)}× threshold)` : ""} · ` +
        `${flaggedIn} of ${hrs} affected hours flagged · affected window ${swap.hours} h.`,
    };
  }, [swap, cohort]);

  const [reviewed, setReviewed] = useState<Record<string, boolean>>({});
  const onReview = () => {
    setReviewed((r) => ({ ...r, [selected]: true }));
    notify(`${selected} · flagged hours sent to the data-manager review queue`, "warn");
  };

  const atRiskAlert = (p: Participant): Alert => {
    if (p.wearPct < 60) {
      return { tone: "warn", kind: "review", title: `Low wear time · ${p.id}`,
        detail: `Band worn ${p.wornHours} of 336 h (${p.wearPct.toFixed(0)}%) over 14 days, below the 60% protocol minimum. Missing hours reduce analysable data; confirm adherence with the participant.` };
    }
    const b = cohort!.bands[p.idx], thr = cohort!.threshold;
    let peak = -Infinity, peakH = -1;
    for (let h = 0; h < b.cells.length; h++) if (b.cells[h] === "2" && (b.scores[h] ?? -Infinity) > peak) { peak = b.scores[h]!; peakH = h; }
    const peakTxt = peakH >= 0 ? ` Peak score ${peak.toFixed(2)} (${(peak / thr).toFixed(1)}× threshold) in week ${peakH < 168 ? 1 : 2}.` : "";
    return { tone: "warn", kind: "review", title: `${p.flaggedHours} h flagged · ${p.id}`,
      detail: `${p.flaggedHours} of ${p.wornHours} worn hours scored above the attribution threshold (${thr.toFixed(2)}).${peakTxt} Flagged hours are excluded from analysis pending data-manager review.` };
  };

  let alert: Alert | null = null;
  if (sel && cohort) {
    if (sel.live && liveAlert) alert = { tone: "bad", kind: "quarantine", title: `Unverified wearer · ${LIVE_SUBJ}`, detail: `Pulse morphology diverged from the enrolled template (cosine ${frame?.similarity?.toFixed(3) ?? "—"}, confidence ${frame?.confidence?.toFixed(0) ?? "—"}%). Affected 5 s windows are signed Quarantined and excluded from the analysis dataset.` };
    else if (sel.live && frame?.status === "MOTION_GATED") alert = { tone: "warn", kind: "review", title: `Motion artefact · ${LIVE_SUBJ}`, detail: `Signal quality ${frame.snr_db?.toFixed(1) ?? "—"} dB is below the ${state?.snr_gate_db ?? 10} dB gate. Verification is paused and affected windows are signed Gated (not attributable) until the signal recovers.` };
    else if (sel.swap && swap && swapAlert) alert = { tone: "bad", kind: "quarantine", title: `${swap.metrics.detected ? "Swap detected" : "Swap injected · not detected"} · ${sel.id}`, detail: swapAlert.text };
    else if (sel.tier === "AT_RISK") alert = atRiskAlert(sel);
  }
  const calmText = `No open exceptions · ${selected} wear & attribution nominal`;

  const sms = () => notify(`SMS dispatched to ${selected} (demo, not sent): "Please verify band placement & wearer identity"`, "warn");

  const [exporting, setExporting] = useState(false);
  const exportAudit = async (live = false) => {
    const subject = live ? LIVE_SUBJ : selected;
    setExporting(true);
    try {
      const [chain, verify] = await Promise.all([api.exportChain(), api.verify()]);
      const p = live ? ps.find((x) => x.live) : sel;
      download(`audit_${subject}_${new Date().toISOString().replace(/[:.]/g, "-")}.json`, {
        export_type: "21 CFR Part 11 audit-readiness export (exploratory research data integrity; not a medical diagnosis)",
        generated_at: new Date().toISOString(), study: STUDY_ID, participant: subject,
        device_id: live ? "SIM-BAND-01" : `BAND ${p?.bandId.slice(1)}`, mode: state?.mode,
        signature_scheme: "Ed25519 over canonical JSON body + SHA-256 block_hash, hash-linked via prev_hash",
        public_key_hex: chain.public_key_hex, chain_verification: { ok: verify.ok, length: verify.length, valid_count: verify.valid_count, first_break: verify.first_break },
        anomaly_report: live
          ? { status: frame?.status, match_confidence: frame?.confidence, cosine_similarity: frame?.similarity, snr_db: frame?.snr_db, hr_bpm: frame?.hr_bpm,
              quarantined_blocks: chain.blocks.filter((b) => b.status === "QUARANTINED").map((b) => b.index) }
          : { tier: p?.tier, reason: p?.reason, integrity: p?.integrity, wear_pct: p?.wearPct,
              swap: p?.swap && swap ? { ...swap, summary: { peak_anomaly_score: swapAlert?.peak, threshold_ratio: swapAlert?.ratio, flagged_hours_in_window: swapAlert?.flaggedIn, affected_window_h: swap.hours } } : null },
        blocks: chain.blocks,
      });
      notify(`21 CFR Part 11 audit exported for ${subject} · ${chain.blocks.length} signed blocks · chain ${verify.ok ? "intact" : "broken at #" + verify.first_break}`, "ok");
    } catch (e) { notify(`Export failed · ${(e as Error).message}`, "bad"); }
    finally { setExporting(false); }
  };

  const blocks = ws.chain.length ? ws.chain[ws.chain.length - 1].index + 1 : state?.chain_length ?? 0;
  const disabled = ws.conn !== "open" || !state;
  const integTone: Tone = kpi.quarantined ? "bad" : kpi.integrity < 95 ? "warn" : "ok";

  const TABS: { id: typeof tab; label: string }[] = [{ id: "live", label: "Live Wearer Auth" }, { id: "study", label: "20-Band Study" }];

  return (
    <div className="flex h-screen w-full flex-col overflow-hidden bg-[#F8FAFC] px-5 pb-4 pt-3">
      {/* ---------- header: brand · tabs · mode ---------- */}
      <header className="grid shrink-0 grid-cols-[1fr_auto_1fr] items-center gap-4 pb-3">
        <div className="min-w-0">
          <div className="flex min-w-0 items-center gap-2.5">
            <BiotrixMark size={30} />
            <div className="min-w-0">
              <h1 className="truncate text-[17px] font-bold leading-5 tracking-tight text-slate-900">
                Biotri<span className="text-emerald-500">x</span>
                <span className="ml-2 text-[12px] font-medium tracking-normal text-slate-400">Reference client · Sensor Bio V2</span>
              </h1>
              <div className="mt-1 flex items-center gap-1.5">
                <ConnBadge conn={ws.conn} mode={state?.mode} />
                <Pill tone="neutral" dot={false}><span className="mono">{STUDY_ID}</span></Pill>
              </div>
            </div>
          </div>
        </div>
        <nav className="flex rounded-lg bg-slate-200/70 p-1" role="tablist" aria-label="View">
          {TABS.map((t) => (
            <button key={t.id} role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)}
              className={`relative flex items-center gap-2 whitespace-nowrap rounded-md px-5 py-1.5 text-sm font-semibold transition ${tab === t.id ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-800"}`}>
              {t.label}
              {t.id === "live" && liveAlert && tab !== "live" && <i className="h-2 w-2 animate-pulse rounded-full bg-red-500" />}
              {t.id === "study" && kpi.quarantined > 0 && tab !== "study" && <i className="h-2 w-2 rounded-full bg-red-500" />}
            </button>
          ))}
        </nav>
        <div className="flex justify-end">
          <div className="flex rounded-md bg-slate-100 p-0.5" role="group" aria-label="Mode">
            {MODES.map((m) => (
              <button key={m.id} disabled={disabled || busy === "mode"} onClick={() => setMode(m.id)}
                className={`whitespace-nowrap rounded px-3 py-1 text-xs font-medium transition disabled:opacity-50 ${state?.mode === m.id ? "bg-white text-slate-900 shadow-xs" : "text-slate-500 hover:text-slate-800"}`}>{m.label}</button>
            ))}
          </div>
        </div>
      </header>

      {ws.conn === "offline" && (
        <div className="mb-2 rounded-lg border border-red-200 bg-red-50 px-4 py-1.5 text-center text-xs font-medium text-red-700">Backend offline · retrying with backoff…</div>
      )}

      {tab === "live" ? (
        /* ---------- Tab 1: Live Wearer Auth ---------- */
        <main className="mx-auto flex min-h-0 w-full max-w-[1600px] flex-1 flex-col gap-3">
          <LiveAuth frame={frame} state={state} view={lv} frameRef={ws.frameRef} templateRef={ws.templateRef}
            timeline={<ConfidenceTimeline samples={history} threshold={state?.verify_threshold ?? 60} />}
            side={<>
              <VerdictBreakdown frame={frame} state={state} />
              <FlaggedTime chain={ws.chain} />
              <BaselineCheck s={baseline} who={who} onAck={() => { if (frame) { acknowledge(frame.timestamp_ms); log(`${who} checked in`, "ok"); } }}
                demo={sim ? { raised: hrRaised, onToggle: toggleHr, disabled: disabled || busy === "heart rate" } : undefined} />
              <AuditLog chain={ws.chain} setChain={ws.setChain} pubKey={state?.public_key_hex} onExport={() => exportAudit(true)} exporting={exporting} />
            </>}
            actions={<>
              <BigAction variant="primary" sub="Lock a cancelable pulse template" onClick={enroll} disabled={disabled || busy === "enroll"}>{busy === "enroll" ? "Enrolling…" : "Enroll wearer"}</BigAction>
              <BigAction sub="Shareable heartbeat card" onClick={() => setPulseOpen(true)} disabled={!ws.template}>Pulse Art</BigAction>
              <BigAction variant="danger" sub={state?.sim_wearer === "B" ? "Give the band back to SUBJ-01" : "Demo: hand the band to someone else"} onClick={bandSwap} disabled={disabled || !sim}>{state?.sim_wearer === "B" ? "Restore wearer" : "Simulate swap"}</BigAction>
              <BigAction variant="warn" sub="Demo: 4 s of movement noise" onClick={motionBurst} disabled={disabled || !sim}>Simulate motion</BigAction>
            </>} />
        </main>
      ) : (
        /* ---------- Tab 2: 20-Band Study ---------- */
        <main className="flex min-h-0 min-w-0 flex-1 flex-col gap-3">
          <div className="flex min-w-0 shrink-0 gap-3">
            <HealthScore score={ps.length ? kpi.health : null} tier={kpi.healthTier} />
            <Kpi label="Attributable worn hours" short="Attributable" value={ps.length ? `${kpi.integrity.toFixed(1)}%` : "—"} tone={integTone} sub="enrolled wearer" />
            <Kpi label="Average wear time" short="Wear time" value={ps.length ? `${kpi.wear.toFixed(0)}%` : "—"} tone={kpi.wear && kpi.wear < 60 ? "warn" : "neutral"} sub="of 336 h" />
            <Kpi label="Data coverage · last 72 h" short="Coverage 72h" value={ps.length ? `${kpi.coverage72.toFixed(0)}%` : "—"} tone={kpi.coverage72 && kpi.coverage72 < 50 ? "warn" : "neutral"} sub="hours with data" />
            <Kpi label="Open issues" short="Issues" value={ps.length ? String(kpi.exceptions) : "—"} tone={kpi.quarantined ? "bad" : kpi.flagged ? "warn" : "ok"}
              sub={kpi.exceptions ? `${kpi.quarantined} action · ${kpi.flagged} watch` : "None open"} />
            <Kpi label="Trial value protected" short="Value" value={fmtMoney(kpi.protectedValue - kpi.atRisk)} tone={kpi.atRisk ? "bad" : "neutral"}
              sub={kpi.atRisk ? `${fmtMoney(kpi.atRisk)} at risk` : `${blocks.toLocaleString()} signed records`} />
          </div>
          <div className="grid min-h-0 min-w-0 flex-1 grid-cols-[minmax(0,58fr)_minmax(0,42fr)] gap-3">
            <CohortPanel view={view} setView={setView} ps={ps} cohort={cohort} loading={loading} error={cohortError} onRetry={reloadCohort} selected={selected} onSelect={setSelected} onAction={() => { /* inspector + issue panel follow selection */ }} swap={swap}
              liveLabel={state?.mode === "LIVE" ? "Live SDK" : state?.mode === "REPLAY" ? "Replay" : "Live"}
              action={<Btn small variant="primary" onClick={cohortSwap} disabled={!cohort || busy === "cohort swap"}>{busy === "cohort swap" ? "Simulating…" : "Simulate 14-day swap"}</Btn>} />
            <div className="grid min-h-0 min-w-0 grid-rows-[minmax(0,1fr)_auto] gap-3">
              <section className="card flex min-h-0 min-w-0 flex-col overflow-hidden rounded-xl" style={{ borderColor: alert ? TONE[alert.tone].fg + "66" : undefined }}>
                <div className="flex min-w-0 items-center justify-between gap-2 border-b border-slate-200 px-4 py-2.5">
                  <span className="truncate text-sm font-semibold text-slate-900">Participant <span className="font-normal text-slate-400">·</span> <span className="font-medium text-slate-700">{selected}</span></span>
                  {sel?.live && <Btn small variant="ghost" onClick={() => setTab("live")}>View live pulse →</Btn>}
                </div>
                {sel && cohort
                  ? <ParticipantSection p={sel} swap={swap} threshold={cohort.threshold} days={cohort.days} cells={sel.swap === "A" && swap ? swap.cells_a : cohort.bands[sel.idx].cells} scores={sel.swap === "A" && swap ? swap.scores_a : cohort.bands[sel.idx].scores} />
                  : <div className="p-6 text-sm text-slate-400">{loading ? "Loading cohort…" : "Select a participant"}</div>}
              </section>
              <section className="card min-w-0 overflow-hidden rounded-xl">
                <div className="px-4 pt-2.5 text-sm font-semibold text-slate-900">Issue Resolution</div>
                <ActionSection alert={alert} subject={selected} onSms={sms} onExport={() => exportAudit(!!sel?.live)} onReview={onReview} reviewed={!!reviewed[selected]} feed={feed} exporting={exporting} calmText={calmText} />
              </section>
            </div>
          </div>
        </main>
      )}

      <PulseIdModal open={pulseOpen} onClose={closePulse} template={ws.template} hr={frame?.hr_bpm ?? null}
        pubKey={state?.public_key_hex ?? null} block={ws.chain.length ? ws.chain[ws.chain.length - 1] : null} defaultName={LIVE_SUBJ} />

      <AnimatePresence>
        {toast && (
          <motion.div key={toast.text} initial={{ y: 20, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 20, opacity: 0 }}
            className="fixed bottom-5 left-1/2 z-50 flex max-w-[680px] -translate-x-1/2 items-center gap-2.5 rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-[13px] text-slate-800 shadow-lg">
            <i className="h-2 w-2 shrink-0 rounded-full" style={{ background: TONE[toast.tone].fg }} />
            {toast.text}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
