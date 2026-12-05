"use client";
import { C } from "@/lib/colors";
import { Panel } from "@/components/ui/Panel";
import { Tag } from "@/components/ui/Tag";
import { ChainPanel } from "./ChainPanel";
import { ControlBar } from "./ControlBar";
import { PulseGhost } from "./PulseGhost";
import { Telemetry } from "./Telemetry";
import type { useWearerSocket } from "@/hooks/useWearerSocket";

export function LiveMonitor({ ws }: { ws: ReturnType<typeof useWearerSocket> }) {
  const { conn, state, setState, frame, frameRef, templateRef, chain, setChain } = ws;
  const sim = frame?.simulated;
  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_380px]">
      <div className="space-y-4">
        <Panel><ControlBar state={state} setState={setState} offline={conn !== "open"} /></Panel>
        <Panel title="Pulse Ghost · template vs live beat"
          right={<div className="flex items-center gap-2">
            {sim && <Tag color={C.amber} pulse>Simulated signal</Tag>}
            <span className="mono text-[10px] text-zinc-500">{state?.mode ?? "--"}</span>
          </div>}>
          <PulseGhost frameRef={frameRef} templateRef={templateRef} />
        </Panel>
        <Panel title="Telemetry"><Telemetry frame={frame} state={state} /></Panel>
      </div>
      <ChainPanel chain={chain} setChain={setChain} pubKey={state?.public_key_hex} />
    </div>
  );
}
