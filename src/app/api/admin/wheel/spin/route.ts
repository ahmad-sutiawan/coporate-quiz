import { NextRequest, NextResponse } from "next/server";
import { verifyAdminRequest } from "@/lib/admin-auth";
import { getQuizStore } from "@/lib/store";
import { createServerSpinPlan } from "@/lib/wheel";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const auth = await verifyAdminRequest(req);
  if (!auth.ok) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const store = getQuizStore();
    const current = await store.getWheelLiveState();

    if (current.activeSpin) {
      return NextResponse.json(
        {
          error:
            "Masih ada putaran aktif atau pemenang yang belum dikonfirmasi. Selesaikan putaran sebelumnya terlebih dahulu.",
          state: current,
          serverTime: Date.now(),
        },
        { status: 409 }
      );
    }

    const now = Date.now();
    const activeSpin = createServerSpinPlan(
      current.participants,
      current.settings,
      current.currentRotation,
      now
    );

    const updated = await store.saveWheelLiveState({
      ...current,
      activeSpin,
      version: current.version + 1,
      updatedAt: now,
    });

    return NextResponse.json(
      { state: updated, serverTime: Date.now() },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : "Gagal memutar roda undian.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
