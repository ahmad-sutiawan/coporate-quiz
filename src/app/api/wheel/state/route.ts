import { NextRequest, NextResponse } from "next/server";
import { constantTimeEqual } from "@/lib/security";
import { getQuizStore } from "@/lib/store";
import { toWheelStagePublicState } from "@/lib/wheel";

export const dynamic = "force-dynamic";

/**
 * Read-only Stage Screen endpoint (/stage/wheel?k=<stageKey>).
 * Protected by the session's stageKey so projector/TV can display the wheel
 * without admin login while keeping employee participant data safe from public scraping.
 */
export async function GET(req: NextRequest) {
  try {
    const key = req.nextUrl.searchParams.get("k")?.trim() || "";
    const store = getQuizStore();
    const live = await store.getWheelLiveState();

    if (!key || !constantTimeEqual(key, live.stageKey)) {
      return NextResponse.json(
        { error: "Link Layar Panggung tidak valid atau sudah diperbarui oleh Admin." },
        { status: 403, headers: { "Cache-Control": "no-store" } }
      );
    }

    const publicState = toWheelStagePublicState(live, Date.now());
    return NextResponse.json(publicState, {
      status: 200,
      headers: {
        "Cache-Control": "no-store",
        "X-Wheel-Version": String(publicState.version),
      },
    });
  } catch (err) {
    console.error("[GET /api/wheel/state]", err);
    return NextResponse.json({ error: "Gagal memuat state layar panggung." }, { status: 500 });
  }
}
