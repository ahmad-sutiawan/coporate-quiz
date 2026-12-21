import { NextRequest, NextResponse } from "next/server";
import { verifyAdminRequest } from "@/lib/admin-auth";
import { getQuizStore } from "@/lib/store";
import {
  sanitizeWheelHistory,
  sanitizeWheelParticipants,
  sanitizeWheelSettings,
} from "@/lib/wheel";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const auth = await verifyAdminRequest(req);
  if (!auth.ok) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const store = getQuizStore();
    const live = await store.getWheelLiveState();
    return NextResponse.json(
      { state: live, serverTime: Date.now() },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    console.error("[GET /api/admin/wheel/live]", err);
    return NextResponse.json({ error: "Gagal memuat sesi spinner." }, { status: 500 });
  }
}

export async function PUT(req: NextRequest) {
  const auth = await verifyAdminRequest(req);
  if (!auth.ok) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = (await req.json()) as Record<string, unknown>;
    const store = getQuizStore();
    const current = await store.getWheelLiveState();

    // Prevent mutating participants while a spin is actively running
    const now = Date.now();
    if (
      current.activeSpin &&
      now < current.activeSpin.startedAt + current.activeSpin.durationMs &&
      body.participants !== undefined
    ) {
      return NextResponse.json(
        { error: "Tidak dapat mengubah daftar peserta saat roda sedang berputar." },
        { status: 409 }
      );
    }

    const nextTitle =
      typeof body.eventTitle === "string"
        ? body.eventTitle.trim().slice(0, 140) || "Undian Doorprize BPS"
        : current.eventTitle;

    const nextParticipants =
      body.participants !== undefined
        ? sanitizeWheelParticipants(body.participants)
        : current.participants;

    const nextSettings =
      body.settings !== undefined
        ? sanitizeWheelSettings(body.settings)
        : current.settings;

    const nextHistory =
      body.history !== undefined
        ? sanitizeWheelHistory(body.history)
        : current.history;

    const updated = await store.saveWheelLiveState({
      ...current,
      eventTitle: nextTitle,
      participants: nextParticipants,
      settings: nextSettings,
      history: nextHistory,
      version: current.version + 1,
      updatedAt: now,
    });

    return NextResponse.json(
      { state: updated, serverTime: Date.now() },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    console.error("[PUT /api/admin/wheel/live]", err);
    return NextResponse.json({ error: "Gagal menyimpan perubahan spinner." }, { status: 500 });
  }
}
