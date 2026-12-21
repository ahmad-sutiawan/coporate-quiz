import { NextRequest, NextResponse } from "next/server";
import { verifyAdminRequest } from "@/lib/admin-auth";
import { getQuizStore } from "@/lib/store";
import {
  sanitizeWheelHistory,
  sanitizeWheelParticipants,
  sanitizeWheelSettings,
  toWheelTemplateSummary,
} from "@/lib/wheel";

export const dynamic = "force-dynamic";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await verifyAdminRequest(req);
  if (!auth.ok) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const { id } = await context.params;
    const store = getQuizStore();
    const template = await store.getWheelTemplate(id);
    if (!template) {
      return NextResponse.json({ error: "Template tidak ditemukan." }, { status: 404 });
    }
    return NextResponse.json(
      { template },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    console.error("[GET /api/admin/wheel/templates/[id]]", err);
    return NextResponse.json({ error: "Gagal memuat detail template." }, { status: 500 });
  }
}

export async function PUT(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await verifyAdminRequest(req);
  if (!auth.ok) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const { id } = await context.params;
    const store = getQuizStore();
    const existing = await store.getWheelTemplate(id);
    if (!existing) {
      return NextResponse.json({ error: "Template tidak ditemukan." }, { status: 404 });
    }

    const body = (await req.json()) as {
      name?: string;
      description?: string;
      eventTitle?: string;
      participants?: unknown;
      settings?: unknown;
      history?: unknown;
    };

    const nextName =
      typeof body.name === "string" && body.name.trim()
        ? body.name.trim().slice(0, 120)
        : existing.name;

    const updated = await store.saveWheelTemplate({
      ...existing,
      name: nextName,
      description:
        typeof body.description === "string"
          ? body.description.trim().slice(0, 240)
          : existing.description,
      eventTitle:
        typeof body.eventTitle === "string" && body.eventTitle.trim()
          ? body.eventTitle.trim().slice(0, 140)
          : existing.eventTitle,
      participants:
        body.participants !== undefined
          ? sanitizeWheelParticipants(body.participants)
          : existing.participants,
      settings:
        body.settings !== undefined
          ? sanitizeWheelSettings(body.settings)
          : existing.settings,
      history:
        body.history !== undefined
          ? sanitizeWheelHistory(body.history)
          : existing.history,
      updatedAt: Date.now(),
    });

    // Keep live state's activeTemplateName in sync if currently linked
    const live = await store.getWheelLiveState();
    let updatedLive = live;
    if (live.activeTemplateId === updated.id && live.activeTemplateName !== updated.name) {
      updatedLive = await store.saveWheelLiveState({
        ...live,
        activeTemplateName: updated.name,
        version: live.version + 1,
        updatedAt: Date.now(),
      });
    }

    return NextResponse.json(
      {
        template: updated,
        summary: toWheelTemplateSummary(updated),
        liveState: updatedLive,
      },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    console.error("[PUT /api/admin/wheel/templates/[id]]", err);
    return NextResponse.json({ error: "Gagal memperbarui template." }, { status: 500 });
  }
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await verifyAdminRequest(req);
  if (!auth.ok) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const { id } = await context.params;
    const store = getQuizStore();
    const res = await store.deleteWheelTemplate(id);
    if (!res.ok) {
      return NextResponse.json({ error: res.error || "Template tidak ditemukan." }, { status: 404 });
    }

    // Unlink if the deleted template was the active template
    const live = await store.getWheelLiveState();
    let updatedLive = live;
    if (live.activeTemplateId === id) {
      updatedLive = await store.saveWheelLiveState({
        ...live,
        activeTemplateId: null,
        activeTemplateName: null,
        version: live.version + 1,
        updatedAt: Date.now(),
      });
    }

    return NextResponse.json(
      { ok: true, liveState: updatedLive },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    console.error("[DELETE /api/admin/wheel/templates/[id]]", err);
    return NextResponse.json({ error: "Gagal menghapus template." }, { status: 500 });
  }
}
