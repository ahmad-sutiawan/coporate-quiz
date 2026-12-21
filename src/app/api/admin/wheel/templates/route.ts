import { NextRequest, NextResponse } from "next/server";
import { verifyAdminRequest } from "@/lib/admin-auth";
import { getQuizStore } from "@/lib/store";
import {
  sanitizeWheelHistory,
  sanitizeWheelParticipants,
  sanitizeWheelSettings,
  toWheelTemplateSummary,
  type WheelTemplate,
} from "@/lib/wheel";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const auth = await verifyAdminRequest(req);
  if (!auth.ok) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const store = getQuizStore();
    const templates = await store.listWheelTemplates();
    return NextResponse.json(
      { templates },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    console.error("[GET /api/admin/wheel/templates]", err);
    return NextResponse.json({ error: "Gagal memuat daftar template." }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const auth = await verifyAdminRequest(req);
  if (!auth.ok) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = (await req.json()) as {
      name?: string;
      description?: string;
      eventTitle?: string;
      participants?: unknown;
      settings?: unknown;
      history?: unknown;
      includeHistory?: boolean;
      linkToLive?: boolean;
    };

    const name = String(body.name || "").trim().slice(0, 120);
    if (!name) {
      return NextResponse.json({ error: "Nama template wajib diisi." }, { status: 400 });
    }

    const store = getQuizStore();
    const live = await store.getWheelLiveState();
    const now = Date.now();

    const participants =
      body.participants !== undefined
        ? sanitizeWheelParticipants(body.participants)
        : live.participants;
    const settings =
      body.settings !== undefined ? sanitizeWheelSettings(body.settings) : live.settings;
    const includeHistory = Boolean(body.includeHistory);
    const history = includeHistory
      ? body.history !== undefined
        ? sanitizeWheelHistory(body.history)
        : live.history
      : [];
    const eventTitle =
      typeof body.eventTitle === "string" && body.eventTitle.trim()
        ? body.eventTitle.trim().slice(0, 140)
        : live.eventTitle;

    const template: WheelTemplate = {
      id: `tpl-${now}-${Math.random().toString(36).slice(2, 7)}`,
      name,
      description: String(body.description || "").trim().slice(0, 240),
      eventTitle,
      participants,
      settings,
      history,
      createdBy: auth.username || "admin",
      createdAt: now,
      updatedAt: now,
    };

    const saved = await store.saveWheelTemplate(template);

    let updatedLive = live;
    if (body.linkToLive !== false) {
      updatedLive = await store.saveWheelLiveState({
        ...live,
        activeTemplateId: saved.id,
        activeTemplateName: saved.name,
        version: live.version + 1,
        updatedAt: Date.now(),
      });
    }

    return NextResponse.json(
      {
        template: saved,
        summary: toWheelTemplateSummary(saved),
        liveState: updatedLive,
      },
      { status: 201, headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    console.error("[POST /api/admin/wheel/templates]", err);
    return NextResponse.json({ error: "Gagal menyimpan template baru." }, { status: 500 });
  }
}
