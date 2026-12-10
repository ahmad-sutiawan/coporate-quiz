import { NextResponse } from "next/server";
import { getQuizStore, isVpsRealtimeMode } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function GET() {
  const store = getQuizStore();
  return NextResponse.json({
    ok: true,
    brand: "BPS QUIZ",
    adapter: store.adapterName,
    realtimeMode: isVpsRealtimeMode() ? "vps-sse" : "edge-cached-sync",
    serverTime: Date.now(),
  });
}
