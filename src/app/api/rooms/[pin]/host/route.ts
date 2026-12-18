import { randomBytes } from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { verifyAdminRequest } from "@/lib/admin-auth";
import {
  HostActionBodySchema,
  sha256Hex,
  verifySessionToken,
} from "@/lib/security";
import { getQuizStore } from "@/lib/store";

const UpdateRoomSettingsSchema = z.object({
  newPin: z
    .string()
    .trim()
    .regex(/^\d{6}$/, "PIN harus tepat 6 digit angka.")
    .optional(),
  accessCode: z.string().trim().min(3, "Kode minimal 3 karakter.").max(24).optional(),
  sessionDurationMin: z.number().int().min(1).max(120).optional(),
});

export const dynamic = "force-dynamic";

async function authorizeHost(req: NextRequest, pin: string): Promise<boolean> {
  // 1. Authenticated Admin Cookie always has authority over active rooms
  const adminCheck = await verifyAdminRequest(req);
  if (adminCheck.ok) return true;

  // 2. Fallback: Room-scoped signed Host Bearer token
  const authHeader = req.headers.get("authorization");
  const token = authHeader?.startsWith("Bearer ") ? authHeader.slice(7) : null;
  const session = await verifySessionToken(token);
  if (!session || session.role !== "HOST" || session.pin !== pin) return false;

  const store = getQuizStore();
  const meta = await store.getRoomMeta(pin);
  if (!meta) return false;
  const hash = await sha256Hex(token!);
  return hash === meta.hostTokenHash;
}

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ pin: string }> }
) {
  try {
    const { pin } = await context.params;
    const cleanPin = pin.trim();
    const allowed = await authorizeHost(req, cleanPin);
    if (!allowed) {
      return NextResponse.json({ error: "Akses Host tidak valid." }, { status: 401 });
    }

    const store = getQuizStore();
    const [meta, state, players, questions, leaderboard] = await Promise.all([
      store.getRoomMeta(cleanPin),
      store.getPublicState(cleanPin),
      store.getHostPlayers(cleanPin),
      store.getQuestionsForHost(cleanPin),
      store.getLeaderboard(cleanPin, 20),
    ]);

    if (!state || !meta) {
      return NextResponse.json({ error: "Room tidak ditemukan." }, { status: 404 });
    }

    return NextResponse.json(
      {
        state,
        accessCode: meta.accessCode,
        accessGrantKey: meta.accessGrantKey,
        players: players.slice(0, 200),
        totalPlayers: players.length,
        questions: questions ?? [],
        leaderboard,
        adapter: store.adapterName,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    console.error("[GET /api/rooms/[pin]/host]", err);
    return NextResponse.json({ error: "Gagal memuat dashboard Host." }, { status: 500 });
  }
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ pin: string }> }
) {
  try {
    const { pin } = await context.params;
    const cleanPin = pin.trim();
    const allowed = await authorizeHost(req, cleanPin);
    if (!allowed) {
      return NextResponse.json({ error: "Akses Host tidak valid." }, { status: 401 });
    }

    const body = await req.json();
    const parsed = HostActionBodySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Aksi Host tidak valid." }, { status: 400 });
    }

    const store = getQuizStore();
    const result = await store.applyHostAction({
      pin: cleanPin,
      action: parsed.data.action,
      questionIndex: parsed.data.questionIndex,
      playerId: parsed.data.playerId,
    });

    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: 400 });
    }

    return NextResponse.json({ ok: true, state: result.state });
  } catch (err) {
    console.error("[POST /api/rooms/[pin]/host]", err);
    return NextResponse.json({ error: "Gagal menjalankan aksi Host." }, { status: 500 });
  }
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ pin: string }> }
) {
  try {
    const { pin } = await context.params;
    const cleanPin = pin.trim();
    const allowed = await authorizeHost(req, cleanPin);
    if (!allowed) {
      return NextResponse.json({ error: "Akses Host tidak valid." }, { status: 401 });
    }

    const body = await req.json();
    const parsed = UpdateRoomSettingsSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Pengaturan ruangan tidak valid." },
        { status: 400 }
      );
    }

    const store = getQuizStore();
    const result = await store.updateRoomSettings({
      pin: cleanPin,
      newPin: parsed.data.newPin,
      accessCode: parsed.data.accessCode,
      newAccessGrantKey: parsed.data.accessCode ? randomBytes(18).toString("base64url") : undefined,
      sessionDurationMin: parsed.data.sessionDurationMin,
    });

    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: 400 });
    }

    return NextResponse.json({
      ok: true,
      pin: result.pin,
      accessCode: result.accessCode,
      accessGrantKey: result.accessGrantKey,
      state: result.state,
    });
  } catch (err) {
    console.error("[PATCH /api/rooms/[pin]/host]", err);
    return NextResponse.json({ error: "Gagal memperbarui pengaturan ruangan." }, { status: 500 });
  }
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ pin: string }> }
) {
  try {
    const { pin } = await context.params;
    const cleanPin = pin.trim();
    const allowed = await authorizeHost(req, cleanPin);
    if (!allowed) {
      return NextResponse.json({ error: "Akses Host tidak valid." }, { status: 401 });
    }

    const store = getQuizStore();
    const result = await store.deleteRoom(cleanPin);
    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: 404 });
    }

    return NextResponse.json({ ok: true, deletedPin: cleanPin });
  } catch (err) {
    console.error("[DELETE /api/rooms/[pin]/host]", err);
    return NextResponse.json({ error: "Gagal menghapus ruangan." }, { status: 500 });
  }
}
