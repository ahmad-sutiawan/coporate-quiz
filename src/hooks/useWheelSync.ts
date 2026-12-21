"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { WheelStagePublicState } from "@/lib/wheel";

export const WHEEL_BROADCAST_CHANNEL = "bps_wheel_live_sync_v1";

interface WheelBroadcastPayload {
  type: "STATE_UPDATE";
  stageKey: string;
  state: WheelStagePublicState;
}

/**
 * Broadcasts an updated wheel state to any open Stage Screen tabs in the same browser
 * for instant (<5ms) dual-monitor sync alongside server polling.
 */
export function broadcastWheelStageState(
  stageKey: string,
  state: WheelStagePublicState
): void {
  if (typeof window === "undefined" || typeof BroadcastChannel === "undefined") return;
  try {
    const ch = new BroadcastChannel(WHEEL_BROADCAST_CHANNEL);
    const msg: WheelBroadcastPayload = {
      type: "STATE_UPDATE",
      stageKey,
      state,
    };
    ch.postMessage(msg);
    ch.close();
  } catch {
    // Ignore BroadcastChannel errors in restricted browsers
  }
}

interface UseWheelSyncOptions {
  stageKey: string | null;
  enabled?: boolean;
  intervalMs?: number;
}

/**
 * Dual-transport real-time sync hook for the Spinning Wheel Stage Screen:
 * 1. BroadcastChannel for instant (<5ms) sync when Admin & Stage are on the same computer
 *    (e.g. laptop screen + extended projector display).
 * 2. Lightweight server polling (500ms) with automatic clock-drift compensation when
 *    Admin & Stage run on separate devices over LAN/Internet (Vercel & VPS compatible).
 */
export function useWheelSync({
  stageKey,
  enabled = true,
  intervalMs = 500,
}: UseWheelSyncOptions) {
  const [state, setState] = useState<WheelStagePublicState | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [accessDenied, setAccessDenied] = useState(false);
  const [connected, setConnected] = useState(false);

  const clockOffsetRef = useRef<number>(0);
  const clockInitRef = useRef<boolean>(false);
  const abortRef = useRef<AbortController | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const applyIncomingState = useCallback(
    (
      incoming: WheelStagePublicState,
      options?: { estimatedOffset?: number; fromBroadcast?: boolean }
    ) => {
      const estimatedOffset = options?.estimatedOffset;
      if (typeof estimatedOffset === "number" && Number.isFinite(estimatedOffset)) {
        if (
          !clockInitRef.current ||
          Math.abs(estimatedOffset - clockOffsetRef.current) > 1500
        ) {
          clockOffsetRef.current = estimatedOffset;
          clockInitRef.current = true;
        } else {
          // Smooth EMA clock offset filter
          clockOffsetRef.current = Math.round(
            clockOffsetRef.current * 0.75 + estimatedOffset * 0.25
          );
        }
      }

      setState((prev) => {
        if (
          prev &&
          prev.version === incoming.version &&
          prev.activeSpin?.spinId === incoming.activeSpin?.spinId &&
          prev.participants.length === incoming.participants.length
        ) {
          return prev;
        }
        // Only ignore out-of-order older versions from BroadcastChannel;
        // always trust authoritative server polling (handles server restarts cleanly).
        if (options?.fromBroadcast && prev && incoming.version < prev.version) {
          return prev;
        }
        return incoming;
      });
    },
    []
  );

  const fetchState = useCallback(async () => {
    if (!stageKey) {
      setAccessDenied(true);
      setLoading(false);
      setConnected(false);
      return;
    }

    try {
      abortRef.current?.abort();
      const ctrl = new AbortController();
      abortRef.current = ctrl;

      const t0 = Date.now();
      const res = await fetch(`/api/wheel/state?k=${encodeURIComponent(stageKey)}`, {
        signal: ctrl.signal,
        cache: "no-store",
      });
      const t1 = Date.now();

      if (!res.ok) {
        if (res.status === 403) {
          setAccessDenied(true);
          setError("Link Layar Panggung tidak valid atau sudah diperbarui oleh Admin.");
        } else {
          setError("Gagal terhubung ke server undian.");
        }
        setConnected(false);
        setLoading(false);
        return;
      }

      const data = (await res.json()) as WheelStagePublicState;
      const estimatedServerNow = data.serverTime + Math.round((t1 - t0) / 2);
      const offset = estimatedServerNow - t1;

      setAccessDenied(false);
      setError(null);
      setConnected(true);
      setLoading(false);
      applyIncomingState(data, { estimatedOffset: offset, fromBroadcast: false });
    } catch (err) {
      if ((err as Error).name === "AbortError") return;
      setConnected(false);
      setLoading(false);
    }
  }, [stageKey, applyIncomingState]);

  useEffect(() => {
    if (!enabled || !stageKey) {
      if (!stageKey) {
        setAccessDenied(true);
        setLoading(false);
      }
      return;
    }

    let cancelled = false;
    setLoading(true);
    setAccessDenied(false);

    // 1. Instant same-browser BroadcastChannel listener
    let channel: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== "undefined") {
      try {
        channel = new BroadcastChannel(WHEEL_BROADCAST_CHANNEL);
        channel.onmessage = (ev: MessageEvent<WheelBroadcastPayload>) => {
          if (cancelled) return;
          const payload = ev.data;
          if (
            payload &&
            payload.type === "STATE_UPDATE" &&
            payload.stageKey === stageKey &&
            payload.state
          ) {
            setAccessDenied(false);
            setError(null);
            setConnected(true);
            setLoading(false);
            applyIncomingState(payload.state, { fromBroadcast: true });
          }
        };
      } catch {
        // Fallback to server polling only
      }
    }

    // 2. Server polling loop for cross-device / cross-browser sync
    const loop = async () => {
      if (cancelled) return;
      await fetchState();
      if (cancelled) return;
      timerRef.current = setTimeout(loop, intervalMs);
    };

    loop();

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
      if (channel) channel.close();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [enabled, stageKey, intervalMs, fetchState, applyIncomingState]);

  const getServerNow = useCallback(() => Date.now() + clockOffsetRef.current, []);

  return {
    state,
    loading,
    error,
    accessDenied,
    connected,
    getServerNow,
    refresh: fetchState,
  };
}
