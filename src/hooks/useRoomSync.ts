"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { RoomPublicState } from "@/types/quiz";

interface UseRoomSyncOptions {
  pin: string;
  accessGrantKey?: string | null;
  enabled?: boolean;
  intervalMs?: number;
}

/**
 * Ultra-reliable, zero-freeze realtime sync hook for 2,000+ mobile participants.
 * Uses Edge/Nginx micro-cached polling (s-maxage=1) with random jitter and
 * automatic server-client clock-drift compensation so timers stay 100% accurate
 * even if a device clock is minutes or days off from the VPS/server clock.
 */
export function useRoomSync({
  pin,
  accessGrantKey,
  enabled = true,
  intervalMs = 1100,
}: UseRoomSyncOptions) {
  const [state, setState] = useState<RoomPublicState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [accessDenied, setAccessDenied] = useState(false);
  const [loading, setLoading] = useState(true);

  // Store clock offset in ref so getServerNow() is always fresh without re-triggering effects
  const clockOffsetRef = useRef<number>(0);
  const clockInitializedRef = useRef<boolean>(false);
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
      const res = await fetch(url, {
        signal: ctrl.signal,
        cache: "no-store",
      });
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
      // Compensate for CDN/Nginx micro-cache Age header + half RTT.
      // Because cached responses only shift `serverTime` backwards (never forward),
      // locking to the freshest (largest) offset prevents 1–2s countdown bounce/anomalies!
      const ageSec = Number(res.headers.get("age") || "0");
      const ageMs = Number.isFinite(ageSec) && ageSec > 0 ? ageSec * 1000 : 0;
      const estimatedServerNow = data.serverTime + ageMs + Math.round((t1 - t0) / 2);
      const candidateOffset = estimatedServerNow - t1;
      if (
        !clockInitializedRef.current ||
        candidateOffset > clockOffsetRef.current + 250 ||
        Math.abs(candidateOffset - clockOffsetRef.current) > 8000
      ) {
        clockOffsetRef.current = candidateOffset;
        clockInitializedRef.current = true;
      }

      setAccessDenied(false);
      setState((prev) => {
        const boardSig = (board?: RoomPublicState["leaderboard"]) =>
          board
            ? board
                .map(
                  (e) =>
                    `${e.playerId}:${e.rank}:${e.score}:${e.correctCount}:${e.totalResponseMs}`
                )
                .join("|")
            : "";

        if (
          prev &&
          prev.version === data.version &&
          prev.playerCount === data.playerCount &&
          prev.answeredCount === data.answeredCount &&
          prev.phase === data.phase &&
          prev.currentQuestionIndex === data.currentQuestionIndex &&
          prev.phaseEndsAt === data.phaseEndsAt &&
          boardSig(prev.leaderboard) === boardSig(data.leaderboard)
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
    setLoading(true);
    setAccessDenied(false);

    const loop = async () => {
      if (cancelled) return;
      await fetchState();
      if (cancelled) return;
      // Small jitter (0..300ms) distributes 2,000 clients smoothly across the 1s Edge/Nginx cache window
      const jitter = Math.floor(Math.random() * 300);
      timerRef.current = setTimeout(loop, intervalMs + jitter);
    };

    loop();

    // Instant refresh when mobile user switches back to browser tab
    const onVisibility = () => {
      if (!document.hidden && !cancelled) {
        fetchState();
      }
    };
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      cancelled = true;
      abortRef.current?.abort();
      if (timerRef.current) clearTimeout(timerRef.current);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [enabled, pin, accessGrantKey, intervalMs, fetchState]);

  const getServerNow = useCallback(() => Date.now() + clockOffsetRef.current, []);

  return {
    state,
    error,
    accessDenied,
    loading,
    transport: "edge-sync" as const,
    getServerNow,
    refresh: fetchState,
  };
}
