import { NextRequest, NextResponse } from "next/server";
import { verifyAdminRequest } from "@/lib/admin-auth";
import { getQuizStore } from "@/lib/store";
import { generateWheelStageKey } from "@/lib/wheel";

export const dynamic = "force-dynamic";

/**
 * Rotates the stage access key so previously shared stage links are immediately revoked.
 */
export async function POST(req: NextRequest) {
  const auth = await verifyAdminRequest(req);
  if (!auth.ok) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const store = getQuizStore();
    const current = await store.getWheelLiveState();
    const updated = await store.saveWheelLiveState({
      ...current,
      stageKey: generateWheelStageKey(),
      version: current.version + 1,
      updatedAt: Date.now(),
    });

    return NextResponse.json(
      { state: updated, serverTime: Date.now() },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    console.error("[POST /api/admin/wheel/stage-key]", err);
    return NextResponse.json({ error: "Gagal memperbarui link panggung." }, { status: 500 });
  }
}
