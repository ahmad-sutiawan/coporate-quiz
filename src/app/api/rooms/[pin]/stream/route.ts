import { NextRequest } from "next/server";
import { roomEventBus } from "@/lib/events";
import { constantTimeEqual } from "@/lib/security";
import { getQuizStore, isVpsRealtimeMode } from "@/lib/store";

export const dynamic = "force-dynamic";

/**
 * Optional Server-Sent Events (SSE) push stream for VPS Node.js deployments (RUNTIME_MODE=vps).
 * On Vercel Serverless, returns 204 so clients seamlessly stay on Edge-cached adaptive polling.
 */
export async function GET(
  req: NextRequest,
  context: { params: Promise<{ pin: string }> }
) {
  if (!isVpsRealtimeMode()) {
    return new Response(null, { status: 204 });
  }

  const { pin } = await context.params;
  const cleanPin = pin.trim();
  const store = getQuizStore();
  const meta = await store.getRoomMeta(cleanPin);
  if (!meta) {
    return new Response("Room not found", { status: 404 });
  }
  const grantKey = req.nextUrl.searchParams.get("k")?.trim() || "";
  if (!grantKey || !constantTimeEqual(grantKey, meta.accessGrantKey)) {
    return new Response("Forbidden", { status: 403 });
  }
  const initialState = await store.getPublicState(cleanPin);
  if (!initialState) {
    return new Response("Room not found", { status: 404 });
  }

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    start(controller) {
      const send = (payload: unknown) => {
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(payload)}\n\n`));
        } catch {
          // Closed
        }
      };

      send(initialState);
      const unsubscribe = roomEventBus.subscribe(cleanPin, (nextState) => {
        send(nextState);
      });

      const heartbeat = setInterval(() => {
        try {
          controller.enqueue(encoder.encode(`: keepalive ${Date.now()}\n\n`));
        } catch {
          clearInterval(heartbeat);
        }
      }, 15_000);

      req.signal.addEventListener("abort", () => {
        clearInterval(heartbeat);
        unsubscribe();
        try {
          controller.close();
        } catch {
          // Ignore
        }
      });
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
