"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { RoomPublicState } from "@/types/quiz";

interface UseRoomSyncOptions {
  pin: string;
  enabled?: boolean;
  /** Base polling interval in ms (jitter is added automatically to prevent thundering herd) */
  intervalMs?: number;
}

export function useRoomSync({ pin, enabled = true, intervalMs = 1250 }: UseRoomSyncOptions) {
  const [state, setState] = useState<RoomPublicState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [clockOffsetMs, setClockOffsetMs] = useState(0);
  const [transport, setTransport] = useState<"edge-sync" | "vps-sse">("edge-sync");

  const abortRef = useRef<AbortController | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const fetchState = useCallback(async () => {
    if (!pin) return;
    try {
      abortRef.current?.abort();
      const ctrl = new AbortController();
      abortRef.current = ctrl;

      const t0 = Date.now();
      const res = await fetch(`/api/rooms/${encodeURIComponent(pin)}/state`, {
        signal: ctrl.signal,
      });
      const t1 = Date.now();

      if (!res.ok) {
        if (res.status === 404) {
          setError("Room tidak ditemukan atau sesi telah berakhir.");
        } else {
          setError("Gagal terhubung ke server kuis.");
        }
        setLoading(false);
        return;
      }

      const data = (await res.json()) as RoomPublicState;
      // Estimate server clock offset compensating for half RTT
      const estimatedServerNow = data.serverTime + Math.round((t1 - t0) / 2);
      setClockOffsetMs(estimatedServerNow - t1);
      setState((prev) => {
        if (
          prev &&
          prev.version === data.version &&
          prev.playerCount === data.playerCount &&
          prev.answeredCount === data.answeredCount &&
          prev.phase === data.phase
        ) {
          return prev;
        }
        return data;
      });
      setError(null);
      setLoading(false);
    } catch (err) {
      if ((err as Error).name === "AbortError") return;
      setLoading(false);
    }
  }, [pin]);

  useEffect(() => {
    if (!enabled || !pin) return;

    let cancelled = false;
    let eventSource: EventSource | null = null;

    const scheduleNext = () => {
      if (cancelled) return;
      // Random jitter (0..400ms) spreads 2,000 clients smoothly across the Edge cache window
      const jitter = Math.floor(Math.random() * 400);
      timerRef.current = setTimeout(async () => {
        await fetchState();
        scheduleNext();
      }, intervalMs + jitter);
    };

    // Initial fetch immediately
    fetchState().then(() => {
      if (cancelled) return;
      // Attempt optional VPS SSE stream; if server returns 204 (Vercel), silently keep Edge polling
      if (typeof EventSource !== "undefined") {
        fetch(`/api/rooms/${encodeURIComponent(pin)}/stream`, { method: "HEAD" })
          .then((headRes) => {
            if (cancelled) return;
            if (headRes.status === 200) {
              eventSource = new EventSource(`/api/rooms/${encodeURIComponent(pin)}/stream`);
              eventSource.onopen = () => setTransport("vps-sse");
              eventSource.onmessage = (ev) => {
                try {
                  const data = JSON.parse(ev.data) as RoomPublicState;
                  setClockOffsetMs(data.serverTime - Date.now());
                  setState(data);
                  setError(null);
                  setLoading(false);
                } catch {
                  // Ignore malformed keepalive
                }
              };
              eventSource.onerror = () => {
                eventSource?.close();
                setTransport("edge-sync");
                scheduleNext();
              };
            } else {
              scheduleNext();
            }
          })
          .catch(() => {
            if (!cancelled) scheduleNext();
          });
      } else {
        scheduleNext();
      }
    });

    return () => {
      cancelled = true;
      abortRef.current?.abort();
      if (timerRef.current) clearTimeout(timerRef.current);
      eventSource?.close();
    };
  }, [enabled, pin, intervalMs, fetchState]);

  const getServerNow = useCallback(() => Date.now() + clockOffsetMs, [clockOffsetMs]);

  return {
    state,
    error,
    loading,
    transport,
    getServerNow,
    refresh: fetchState,
  };
}
