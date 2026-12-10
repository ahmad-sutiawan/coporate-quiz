import { NextRequest, NextResponse } from "next/server";
import { verifyAdminRequest } from "@/lib/admin-auth";
import {
  CreateRoomBodySchema,
  checkRateLimit,
  computeAccessGrantKey,
  generateAccessCode,
  generateId,
  generateRoomPin,
  normalizeAccessCode,
  sha256Hex,
  signSessionToken,
} from "@/lib/security";
import { getQuizStore } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const admin = await verifyAdminRequest(req);
    if (!admin.ok) {
      return NextResponse.json(
        { error: "Akses ditolak. Hanya Admin terautentikasi yang dapat membuat sesi kuis." },
        { status: 401 }
      );
    }

    const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
    if (!checkRateLimit(`create:${ip}`, 30, 60_000)) {
      return NextResponse.json(
        { error: "Terlalu banyak permintaan pembuatan room. Coba lagi sebentar." },
        { status: 429 }
      );
    }

    const body = await req.json();
    const parsed = CreateRoomBodySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Data paket kuis tidak valid.", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const store = getQuizStore();
    const requestedPin = parsed.data.quiz.settings.customPin?.trim();
    let pin = requestedPin || generateRoomPin();

    if (requestedPin) {
      const existing = await store.getRoomMeta(requestedPin);
      if (existing) {
        return NextResponse.json(
          { error: `PIN ${requestedPin} sedang aktif digunakan sesi lain. Pilih PIN lain atau kosongkan untuk auto-generate.` },
          { status: 409 }
        );
      }
    } else {
      for (let attempt = 0; attempt < 5; attempt++) {
        const existing = await store.getRoomMeta(pin);
        if (!existing) break;
        pin = generateRoomPin();
      }
    }

    const rawCode = parsed.data.quiz.settings.accessCode?.trim();
    const accessCode = rawCode && rawCode.length >= 3 ? normalizeAccessCode(rawCode) : generateAccessCode();
    const accessGrantKey = await computeAccessGrantKey(pin, accessCode);

    const hostId = generateId("host");
    const hostToken = await signSessionToken({ role: "HOST", pin, sub: hostId });
    const hostTokenHash = await sha256Hex(hostToken);

    const { meta } = await store.createRoom(pin, parsed.data.quiz, hostTokenHash, accessCode, accessGrantKey);

    return NextResponse.json(
      {
        pin: meta.pin,
        hostToken,
        accessCode: meta.accessCode,
        accessGrantKey: meta.accessGrantKey,
        adapter: store.adapterName,
        title: meta.title,
        mode: meta.mode,
      },
      { status: 201 }
    );
  } catch (err) {
    console.error("[POST /api/rooms]", err);
    return NextResponse.json({ error: "Gagal membuat room kuis." }, { status: 500 });
  }
}
