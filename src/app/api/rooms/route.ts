import { NextRequest, NextResponse } from "next/server";
import {
  CreateRoomBodySchema,
  checkRateLimit,
  generateId,
  generateRoomPin,
  sha256Hex,
  signSessionToken,
} from "@/lib/security";
import { getQuizStore } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
    if (!checkRateLimit(`create:${ip}`, 20, 60_000)) {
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

    const requiredPasscode = process.env.HOST_MASTER_PASSCODE?.trim();
    if (requiredPasscode && parsed.data.hostPasscode !== requiredPasscode) {
      return NextResponse.json(
        { error: "Kode akses Host (Passcode) tidak valid." },
        { status: 401 }
      );
    }

    const store = getQuizStore();
    let pin = generateRoomPin();
    for (let attempt = 0; attempt < 5; attempt++) {
      const existing = await store.getRoomMeta(pin);
      if (!existing) break;
      pin = generateRoomPin();
    }

    const hostId = generateId("host");
    const hostToken = await signSessionToken({ role: "HOST", pin, sub: hostId });
    const hostTokenHash = await sha256Hex(hostToken);

    const { meta } = await store.createRoom(pin, parsed.data.quiz, hostTokenHash);

    return NextResponse.json(
      {
        pin: meta.pin,
        hostToken,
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
