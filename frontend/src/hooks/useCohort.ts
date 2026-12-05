"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";
import type { Cohort } from "@/lib/types";

export function useCohort(active: boolean) {
  const [cohort, setCohort] = useState<Cohort | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const started = useRef(false);

  const load = useCallback(() => {
    setLoading(true); setError(null);
    api.cohort().then(setCohort).catch((e: Error) => setError(e.message)).finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    if (active && !started.current) { started.current = true; load(); }
  }, [active, load]);

  return { cohort, error, loading, reload: load };
}
