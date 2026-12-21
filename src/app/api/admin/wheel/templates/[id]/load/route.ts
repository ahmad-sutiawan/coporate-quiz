import { NextRequest, NextResponse } from "next/server";
import { verifyAdminRequest } from "@/lib/admin-auth";
import { getQuizStore } from "@/lib/store";

export const dynamic = "force-dynamic";

/**
 * Loads a saved template into the active live wheel session (as a working copy,
 * keeping the master template safe even when winners are removed during the draw).
 */
export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await verifyAdminRequest(req);
  if (!auth.ok) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const { id } = await context.params;
    const body = (await req.json().catch(() => ({}))) as { resetWinners?: boolean };
    const resetWinners = body.resetWinners !== false; // default true for fresh draw

    const store = getQuizStore();
    const template = await store.getWheelTemplate(id);
    if (!template) {
      return NextResponse.json({ error: "Template tidak ditemukan." }, { status: 404 });
    }

    const current = await store.getWheelLiveState();
    if (current.activeSpin && Date.now() < current.activeSpin.startedAt + current.activeSpin.durationMs) {
      return NextResponse.json(
        { error: "Tunggu hingga putaran roda selesai sebelum memuat template lain." },
        { status: 409 }
      );
    }
    const participants = resetWinners
      ? template.participants.map((p) => ({
          ...p,
          tickets: Math.max(1, p.initialTickets || p.tickets || 1),
          enabled: true,
        }))
      : template.participants.map((p) => ({ ...p }));

    const history = resetWinners ? [] : template.history.map((h) => ({ ...h }));

    const updated = await store.saveWheelLiveState({
      ...current,
      activeTemplateId: template.id,
      activeTemplateName: template.name,
      eventTitle: template.eventTitle,
      participants,
      history,
      settings: { ...template.settings },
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
    console.error("[POST /api/admin/wheel/templates/[id]/load]", err);
    return NextResponse.json({ error: "Gagal memuat template ke sesi aktif." }, { status: 500 });
  }
}
