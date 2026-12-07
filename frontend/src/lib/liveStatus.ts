import type { Tone } from "./colors";
import type { Frame, Link, State } from "./types";

/**
 * One plain-language read of the live band, shared by the band status strip, the banner and the alerts.
 * Written for a coordinator or clinician: what is wrong, on which band, and what to do about it.
 */
export type Step = { key: "bridge" | "band" | "wrist" | "wearer"; title: string; value: string; tone: Tone };
export type LiveView = {
  link: Link;
  device: string | null;
  pid: string | null;
  steps: Step[];
  banner: { label: string; sub: string; tone: Tone };
  /** One "what to do" line when something needs a person to act. */
  hint: { text: string; tone: Tone } | null;
  /** Template was enrolled on the simulator or another band, so comparisons on this band are meaningless. */
  reenroll: string | null;
  /** A real alarm: an enrolled wearer's band is on someone else's wrist. */
  unknownWearer: boolean;
  /** No pulse, or too noisy for longer than a fidget (band off the wrist or loose). */
  offWrist: boolean;
  /** Confidence and pulse numbers mean something right now (hide stale values when off-wrist, unlinked or not enrolled here). */
  showNumbers: boolean;
};

/** Continuous "too noisy" for longer than this almost always means the band is off the wrist or loose. */
export const OFF_WRIST_AFTER_MS = 8000;

const ago = (ms: number | null | undefined) => (ms == null ? null : ms < 1500 ? "just now" : `${Math.round(ms / 1000)} s ago`);
export const fmtClock = (t: number) => new Date(t).toLocaleTimeString([], { hour12: false });

export function liveView(frame: Frame | null, state: State | null, flaggedAt: number | null, gatedForMs = 0): LiveView {
  const mode = frame?.mode ?? state?.mode ?? "SIM_DEMO";
  const live = mode === "LIVE";
  const link: Link = frame?.link ?? (live ? (state?.ingest_connected ? "NO_DATA" : "NO_BRIDGE") : mode === "REPLAY" ? "REPLAY" : "SIM");
  const device = frame?.device_id ?? state?.device_id ?? null;
  const band = device ? `band ${device}` : "the band";
  const enrolled = !!state?.enrolled;
  const pid = state?.participant_id ?? frame?.participant_id ?? null;
  const who = pid ?? "the enrolled wearer";
  const status = frame?.status ?? "ACQUIRING";
  const streaming = link === "STREAMING" || link === "SIM" || link === "REPLAY";
  const hr = frame?.hr_bpm;
  const offWrist = streaming && (status === "NO_PULSE" || (status === "MOTION_GATED" && gatedForMs > OFF_WRIST_AFTER_MS));

  let reenroll: string | null = null;
  if (enrolled && live && state?.template_source && state.template_source !== "LIVE")
    reenroll = `${who}'s pulse was enrolled on the ${state.template_source === "SIM_DEMO" ? "simulator" : "replay recording"}, not on this band`;
  else if (enrolled && live && state?.template_device && device && state.template_device !== device)
    reenroll = `${who}'s pulse was enrolled on band ${state.template_device}, not ${device}`;

  // ---- steps
  const bridge: Step = live
    ? link === "NO_BRIDGE" ? { key: "bridge", title: "iPhone bridge", value: "Not connected", tone: "bad" }
      : { key: "bridge", title: "iPhone bridge", value: "Connected", tone: "ok" }
    : { key: "bridge", title: "Source", value: mode === "REPLAY" ? "Recording" : "Simulator", tone: "accent" };
  const bandStep: Step = { key: "band", title: device ? `Band ${device}` : "Band", tone: "neutral", value: "Waiting for bridge" };
  if (!live) Object.assign(bandStep, { value: "Streaming", tone: "ok" });
  else if (link === "NO_DATA") Object.assign(bandStep, { value: ago(frame?.last_packet_age_ms) ? `No data · last ${ago(frame?.last_packet_age_ms)}` : "No data yet", tone: "bad" });
  else if (link === "STREAMING") Object.assign(bandStep, { value: "Streaming", tone: "ok" });
  const wrist: Step = { key: "wrist", title: "On wrist", value: "—", tone: "neutral" };
  if (streaming) {
    if (offWrist) Object.assign(wrist, { value: status === "NO_PULSE" ? "Off wrist" : "Off wrist or loose", tone: "warn" });
    else if (status === "MOTION_GATED") Object.assign(wrist, { value: "Moving · paused", tone: "warn" });
    else if (status === "ACQUIRING" && !enrolled) Object.assign(wrist, { value: "Detecting pulse…", tone: "neutral" });
    else Object.assign(wrist, { value: hr != null ? `Yes · ${hr.toFixed(0)} bpm` : "Yes", tone: "ok" });
  }
  const wearer: Step = { key: "wearer", title: "Wearer", value: "Not enrolled", tone: "neutral" };
  if (enrolled) {
    if (reenroll) Object.assign(wearer, { value: "Re-enroll on this band", tone: "warn" });
    else if (!streaming || offWrist) Object.assign(wearer, { value: `${who} · not checked`, tone: "neutral" });
    else if (status === "VERIFIED") Object.assign(wearer, { value: `${who} confirmed`, tone: "ok" });
    else if (status === "UNVERIFIED_WEARER") Object.assign(wearer, { value: `Unknown person · not ${who}`, tone: "bad" });
    else if (status === "MOTION_GATED") Object.assign(wearer, { value: "Paused while moving", tone: "warn" });
    else Object.assign(wearer, { value: "Re-checking…", tone: "neutral" });
  }

  // ---- banner + what to do (first match wins)
  const sim = frame?.simulated ? " · simulated signal" : "";
  let bannerV: LiveView["banner"];
  let hint: LiveView["hint"] = null;
  if (live && link === "NO_BRIDGE") {
    bannerV = { label: "Band not connected", sub: "The iPhone bridge app isn't connected to this laptop", tone: "warn" };
    hint = { text: "On the iPhone: open SensorBio Bridge on the same Wi-Fi as this laptop, enter this laptop's address (http://<laptop IP>:8000) and the bridge secret, then connect.", tone: "warn" };
  } else if (live && link === "NO_DATA") {
    bannerV = { label: "Band not sending data", sub: `Bridge connected · ${ago(frame?.last_packet_age_ms) ? `last data ${ago(frame?.last_packet_age_ms)}` : "no data received yet"}`, tone: "warn" };
    hint = { text: "In the bridge app, check the band is paired, charged and streaming. Moving it closer to the iPhone helps.", tone: "warn" };
  } else if (offWrist) {
    bannerV = { label: "Band off wrist", sub: `${status === "NO_PULSE" ? "No pulse" : `No clean pulse for ${Math.round(gatedForMs / 1000)} s`} from ${band} · ${enrolled ? `${who} is not being checked` : "nobody is wearing it"}${sim}`, tone: "warn" };
    hint = { text: "Put the band on snugly, sensor against the skin, about a finger's width above the wrist bone.", tone: "warn" };
  } else if (reenroll && (status === "VERIFIED" || status === "UNVERIFIED_WEARER" || status === "ACQUIRING")) {
    bannerV = { label: "Enroll the wearer on this band", sub: `${reenroll}, so it can't be compared yet`, tone: "warn" };
    hint = { text: `Have ${who} sit still wearing ${band} for 30 seconds, then press Enroll wearer.`, tone: "warn" };
  } else if (status === "UNVERIFIED_WEARER") {
    bannerV = { label: "Unknown person wearing the band", sub: `Not ${who} · ${band}${flaggedAt ? ` · flagged ${fmtClock(flaggedAt)}` : ""} · new data quarantined${sim}`, tone: "bad" };
    hint = { text: `Check who is wearing ${band}. If it should be ${who}, return the band. Readings from now on are excluded from the study.`, tone: "bad" };
  } else if (status === "MOTION_GATED") {
    bannerV = { label: "Paused · motion", sub: `Signal too noisy to judge · no alarm raised${sim}`, tone: "warn" };
  } else if (status === "NOT_ENROLLED") {
    bannerV = { label: "Not enrolled", sub: `Pulse detected on ${band} · press Enroll wearer to lock this person's pulse${sim}`, tone: "neutral" };
  } else if (status === "VERIFIED") {
    const watch = frame?.confidence != null && frame.confidence < (state?.verify_threshold ?? 60) + 15;
    bannerV = watch
      ? { label: "Verified · watch", sub: `Still ${who}, but close to the threshold · ${band}${sim}`, tone: "warn" }
      : { label: "Verified", sub: `Pulse matches ${who} · ${band}${sim}`, tone: "ok" };
  } else {
    bannerV = enrolled
      ? { label: "Re-checking wearer", sub: `Signal is back on ${band} · comparing fresh beats to ${who}${sim}`, tone: "neutral" }
      : { label: "Acquiring", sub: `Locking onto the pulse signal${sim}`, tone: "neutral" };
  }

  return {
    link, device, pid, steps: [bridge, bandStep, wrist, wearer], banner: bannerV, hint, reenroll,
    unknownWearer: status === "UNVERIFIED_WEARER" && !reenroll && streaming, offWrist,
    showNumbers: streaming && !offWrist && !reenroll,
  };
}
