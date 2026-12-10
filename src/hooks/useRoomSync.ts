"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { RoomPublicState } from "@/types/quiz";

interface UseRoomSyncOptions {
  pin: string;
  accessGrantKey?: string | null;
  enabled?: boolean;
  intervalMs?: number;
}

export function useRoomSync({
  pin,
  accessGrantKey,
  enabled = true,
  intervalMs = 1250,
}: UseRoomSyncOptions) {
  const [state, setState] = useState<RoomPublicState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [accessDenied, setAccessDenied] = useState(false);
  const [loading, setLoading] = useState(true);
  const [clockOffsetMs, setClockOffsetMs] = useState(0);
  const [transport, setTransport] = useState<"edge-sync" | "vps-sse">("edge-sync");

  const abortRef = useRef<AbortController | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const fetchState = useCallback(async () => {
    if (!pin || !accessGrantKey) {
      setLoading(false);
      setAccessDenied(true);
      return;
    }
    try {
      abortRef.current?.abort();
      const ctrl = new AbortController();
      abortRef.current = ctrl;

      const t0 = Date.now();
      const url = `/api/rooms/${encodeURIComponent(pin)}/state?k=${encodeURIComponent(accessGrantKey)}`;
      const res = await fetch(url, { signal: ctrl.signal });
      const t1 = Date.now();

      if (!res.ok) {
        if (res.status === 403) {
          setAccessDenied(true);
          setError("Kode Validator tidak valid atau belum diverifikasi.");
        } else if (res.status === 404) {
          setError("Room tidak ditemukan atau sesi telah berakhir.");
        } else {
          setError("Gagal terhubung ke server kuis.");
        }
        setLoading(false);
        return;
      }

      const data = (await res.json()) as RoomPublicState;
      const estimatedServerNow = data.serverTime + Math.round((t1 - t0) / 2);
      setClockOffsetMs(estimatedServerNow - t1);
      setAccessDenied(false);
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
  }, [pin, accessGrantKey]);

  useEffect(() => {
    if (!enabled || !pin || !accessGrantKey) {
      if (!accessGrantKey) {
        setAccessDenied(true);
        setLoading(false);
      }
      return;
    }

    let cancelled = false;
    let eventSource: EventSource | null = null;
    setLoading(true);
    setAccessDenied(false);

    const scheduleNext = () => {
      if (cancelled) return;
      const jitter = Math.floor(Math.random() * 400);
      timerRef.current = setTimeout(async () => {
        await fetchState();
        scheduleNext();
      }, intervalMs + jitter);
    };

    fetchState().then(() => {
      if (cancelled) return;
      const streamUrl = `/api/rooms/${encodeURIComponent(pin)}/stream?k=${encodeURIComponent(accessGrantKey)}`;
      if (typeof EventSource !== "undefined") {
        fetch(streamUrl, { method: "HEAD" })
          .then((headRes) => {
            if (cancelled) return;
            if (headRes.status === 200) {
              eventSource = new EventSource(streamUrl);
              eventSource.onopen = () => setTransport("vps-sse");
              eventSource.onmessage = (ev) => {
                try {
                  const data = JSON.parse(ev.data) as RoomPublicState;
                  setClockOffsetMs(data.serverTime - Date.now());
                  setState(data);
                  setError(null);
                  setLoading(false);
                } catch {
                  // Ignore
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
  }, [enabled, pin, accessGrantKey, intervalMs, fetchState]);

  const getServerNow = useCallback(() => Date.now() + clockOffsetMs, [clockOffsetMs]);

  return {
    state,
    error,
    accessDenied,
    loading,
    transport,
    getServerNow,
    refresh: fetchState,
  };
}
