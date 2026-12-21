import { NextRequest, NextResponse } from "next/server";
import { verifyAdminRequest } from "@/lib/admin-auth";
import { getQuizStore } from "@/lib/store";
import { createDefaultParticipants, DEFAULT_WHEEL_SETTINGS } from "@/lib/wheel";

export const dynamic = "force-dynamic";

/**
 * Starts a fresh live spinner session (blank or with sample data)
 * without touching any saved templates.
 */
export async function POST(req: NextRequest) {
  const auth = await verifyAdminRequest(req);
  if (!auth.ok) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = (await req.json().catch(() => ({}))) as {
      mode?: "blank" | "sample";
      eventTitle?: string;
    };
    const mode = body.mode === "sample" ? "sample" : "blank";
    const eventTitle =
      typeof body.eventTitle === "string" && body.eventTitle.trim()
        ? body.eventTitle.trim().slice(0, 140)
        : "Undian Doorprize BPS";

    const store = getQuizStore();
    const current = await store.getWheelLiveState();

    if (current.activeSpin && Date.now() < current.activeSpin.startedAt + current.activeSpin.durationMs) {
      return NextResponse.json(
        { error: "Tunggu hingga putaran roda selesai sebelum membuat sesi baru." },
        { status: 409 }
      );
    }

    const updated = await store.saveWheelLiveState({
      ...current,
      activeTemplateId: null,
      activeTemplateName: null,
      eventTitle,
      participants: mode === "sample" ? createDefaultParticipants() : [],
      history: [],
      settings: { ...DEFAULT_WHEEL_SETTINGS, soundEnabled: current.settings.soundEnabled },
      currentRotation: 0,
      activeSpin: null,
      version: current.version + 1,
      updatedAt: Date.now(),
    });

    return NextResponse.json(
      { state: updated, serverTime: Date.now() },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    console.error("[POST /api/admin/wheel/new-session]", err);
    return NextResponse.json({ error: "Gagal membuat sesi baru." }, { status: 500 });
  }
}
