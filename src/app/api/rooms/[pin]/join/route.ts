import { NextRequest, NextResponse } from "next/server";
import {
  JoinRoomBodySchema,
  checkRateLimit,
  constantTimeEqual,
  generateId,
  normalizeAccessCode,
  sanitizeDisplayName,
  signSessionToken,
} from "@/lib/security";
import { getQuizStore } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ pin: string }> }
) {
  try {
    const { pin } = await context.params;
    const cleanPin = pin.trim();
    if (!/^\d{6}$/.test(cleanPin)) {
      return NextResponse.json({ error: "Format PIN harus 6 digit." }, { status: 400 });
    }

    const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
    if (!checkRateLimit(`join:${cleanPin}:${ip}`, 500, 60_000)) {
      return NextResponse.json({ error: "Terlalu banyak permintaan join. Coba beberapa detik lagi." }, { status: 429 });
    }

    const body = await req.json();
    const parsed = JoinRoomBodySchema.safeParse(body);
    if (!parsed.success) {
      const firstErr = parsed.error.issues[0]?.message || "Data peserta tidak valid (pastikan Nama & Email benar).";
      return NextResponse.json({ error: firstErr }, { status: 400 });
    }

    const nameCheck = sanitizeDisplayName(parsed.data.name);
    if (!nameCheck.ok) {
      return NextResponse.json({ error: nameCheck.reason }, { status: 400 });
    }

    const store = getQuizStore();
    const meta = await store.getRoomMeta(cleanPin);
    if (!meta) {
      return NextResponse.json({ error: "Room tidak ditemukan." }, { status: 404 });
    }

    // Strict Validator Code / Grant Key enforcement
    const validByKey =
      Boolean(parsed.data.accessGrantKey) &&
      constantTimeEqual(parsed.data.accessGrantKey!.trim(), meta.accessGrantKey);
    const validByCode =
      Boolean(parsed.data.accessCode) &&
      constantTimeEqual(normalizeAccessCode(parsed.data.accessCode!), meta.accessCode);

    if (!validByKey && !validByCode) {
      return NextResponse.json(
        { error: "Kode Validator tidak valid. Akses ruangan ditolak." },
        { status: 403 }
      );
    }

    if (meta.requireUnit && !parsed.data.unit?.trim()) {
      return NextResponse.json({ error: "Unit Kerja / Instansi wajib diisi." }, { status: 400 });
    }

    const playerId = generateId("ply");
    const result = await store.joinPlayer({
      pin: cleanPin,
      playerId,
      name: nameCheck.value,
      email: parsed.data.email,
      unit: parsed.data.unit?.trim(),
      identifier: parsed.data.identifier?.trim(),
    });

    if (!result.ok || !result.player) {
      return NextResponse.json({ error: result.error || "Gagal bergabung." }, { status: result.status || 400 });
    }

    const playerToken = await signSessionToken({
      role: "PLAYER",
      pin: cleanPin,
      sub: result.player.id,
    });

    return NextResponse.json(
      {
        player: result.player,
        playerToken,
        accessGrantKey: meta.accessGrantKey,
        reconnected: Boolean(result.reconnected),
      },
      { status: 200 }
    );
  } catch (err) {
    console.error("[POST /api/rooms/[pin]/join]", err);
    return NextResponse.json({ error: "Gagal bergabung ke room." }, { status: 500 });
  }
}
