"use client";
import { useEffect, useRef, useState } from "react";
import { MOCK, WS_URL } from "@/lib/config";
import { mockSubscribe } from "@/lib/mock";
import type { Block, Frame, Hello, State } from "@/lib/types";

export type Conn = "connecting" | "open" | "offline";
const MAX_BLOCKS = 200;

export function useWearerSocket() {
  const [conn, setConn] = useState<Conn>(MOCK ? "open" : "connecting");
  const [state, setState] = useState<State | null>(null);
  const [frame, setFrame] = useState<Frame | null>(null);
  const [chain, setChain] = useState<Block[]>([]); // ascending by index
  const [template, setTemplate] = useState<number[] | null>(null);
  // Live frame ref for the canvas loop (no re-render per frame needed).
  const frameRef = useRef<Frame | null>(null);
  const templateRef = useRef<number[] | null>(null);

  useEffect(() => {
    let closed = false;
    let ws: WebSocket | null = null;
    let retry = 0;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const onMsg = (m: Hello | Frame | { type: "state"; state: State } | { type: "chain_reset" }) => {
      if (m.type === "hello") {
        setState(m.state);
        setChain(m.chain.slice().sort((a, b) => a.index - b.index));
        templateRef.current = m.template_beat;
        setTemplate(m.template_beat);
      } else if (m.type === "frame") {
        frameRef.current = m;
        setFrame(m);
        if (m.template_beat) { templateRef.current = m.template_beat; setTemplate(m.template_beat); }
        const ab = m.audit_block;
        if (ab) setChain((c) => (c.some((b) => b.index === ab.index) ? c : [...c, ab].slice(-MAX_BLOCKS)));
      } else if (m.type === "state") {
        setState(m.state);
        if (!m.state.enrolled) { templateRef.current = null; setTemplate(null); }
      } else if (m.type === "chain_reset") {
        setChain([]);
      }
    };

    if (MOCK) {
      const un = mockSubscribe(onMsg);
      return () => { closed = true; un(); };
    }

    const connect = () => {
      if (closed) return;
      setConn("connecting");
      try { ws = new WebSocket(WS_URL); } catch { schedule(); return; }
      ws.onopen = () => { retry = 0; setConn("open"); };
      ws.onmessage = (e) => {
        try { onMsg(JSON.parse(e.data as string)); } catch { /* ignore malformed */ }
      };
      ws.onclose = () => { if (!closed) { setConn("offline"); schedule(); } };
      ws.onerror = () => { ws?.close(); };
    };
    const schedule = () => {
      const d = Math.min(8000, 500 * 2 ** retry++);
      timer = setTimeout(connect, d);
    };
    connect();
    return () => {
      closed = true;
      if (timer) clearTimeout(timer);
      // Closing a socket that is still CONNECTING logs a browser warning (React dev mounts twice): close once it opens.
      if (ws?.readyState === WebSocket.CONNECTING) { const w = ws; w.onmessage = null; w.onerror = null; w.onopen = () => w.close(); }
      else ws?.close();
    };
  }, []);

  return { conn, state, setState, frame, frameRef, templateRef, chain, setChain, template };
}
