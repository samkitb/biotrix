import { API_URL, MOCK } from "./config";
import type { Block, ChainVerify, Cohort, Recordings, State, SwapResult } from "./types";
import { mockApi } from "./mock";

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}

async function req<T>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(API_URL + path, {
      method,
      headers: body !== undefined ? { "Content-Type": "application/json" } : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(0, "Backend unreachable");
  }
  if (!res.ok) {
    let detail = `HTTP ${res.status}`;
    try { const j = await res.json(); if (j?.detail) detail = typeof j.detail === "string" ? j.detail : JSON.stringify(j.detail); } catch { /* ignore */ }
    throw new ApiError(res.status, detail);
  }
  return res.json() as Promise<T>;
}

type Mode = State["mode"];
export type EnrollResult = { enrolled: true; participant_id: string; n_beats: number; salt_fingerprint: string; template_beat: number[] };

export const api = MOCK ? mockApi : {
  state: () => req<State>("GET", "/api/state"),
  setMode: (mode: Mode, file?: string) => req<State>("POST", "/api/mode", file ? { mode, file } : { mode }),
  recordings: () => req<Recordings>("GET", "/api/recordings"),
  enroll: (participant_id?: string) => req<EnrollResult>("POST", "/api/enroll", participant_id ? { participant_id } : {}),
  clear: () => req<{ enrolled: false }>("POST", "/api/enroll/clear"),
  swap: (wearer?: "A" | "B") => req<{ wearer: "A" | "B" }>("POST", "/api/sim/swap", wearer ? { wearer } : {}),
  motion: (seconds = 4) => req<{ ok: boolean }>("POST", "/api/sim/motion", { seconds }),
  simHr: (delta: number) => req<{ ok: boolean; sim_hr_offset: number }>("POST", "/api/sim/hr", { delta }),
  chain: (limit = 50) => req<{ public_key_hex: string; length: number; blocks: Block[] }>("GET", `/api/chain?limit=${limit}`),
  verify: () => req<ChainVerify>("GET", "/api/chain/verify"),
  tamper: (i: number) => req<{ tampered_index: number; field: string; old: unknown; new: unknown }>("POST", `/api/chain/tamper/${i}`, {}),
  exportChain: () => req<{ public_key_hex: string; blocks: Block[] }>("GET", "/api/chain/export"),
  resetChain: () => req<{ length: 0 }>("POST", "/api/chain/reset"),
  cohort: () => req<Cohort>("GET", "/api/cohort"),
  simulateSwap: (band_a?: string, band_b?: string, hours?: number) =>
    req<SwapResult>("POST", "/api/cohort/simulate-swap", { ...(band_a ? { band_a } : {}), ...(band_b ? { band_b } : {}), ...(hours ? { hours } : {}) }),
};
