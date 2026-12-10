import { NextRequest, NextResponse } from "next/server";
import {
  VerifyCodeBodySchema,
  checkRateLimit,
  constantTimeEqual,
  normalizeAccessCode,
} from "@/lib/security";
import { getQuizStore } from "@/lib/store";

export const dynamic = "force-dynamic";

/**
 * Visitor Access Gate Validator:
 * Validates PIN + Admin-issued Kode Validator before revealing ANY room metadata.
 * Returns a room-scoped HMAC accessGrantKey (`k`) for Edge-cached /state requests.
 */
export async function POST(
  req: NextRequest,
  context: { params: Promise<{ pin: string }> }
) {
  try {
    const { pin } = await context.params;
    const cleanPin = pin.trim();
    if (!/^\d{6}$/.test(cleanPin)) {
      return NextResponse.json({ error: "Format PIN harus 6 digit angka." }, { status: 400 });
    }

    const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
    if (!checkRateLimit(`verify:${cleanPin}:${ip}`, 400, 60_000)) {
      return NextResponse.json({ error: "Terlalu banyak percobaan verifikasi." }, { status: 429 });
    }

    const body = await req.json();
    const parsed = VerifyCodeBodySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Kode Validator wajib diisi." }, { status: 400 });
    }

    const store = getQuizStore();
    const meta = await store.getRoomMeta(cleanPin);
    if (!meta) {
      return NextResponse.json(
        { error: "PIN Ruangan atau Kode Validator tidak valid." },
        { status: 404 }
      );
    }

    const provided = normalizeAccessCode(parsed.data.accessCode);
    if (!constantTimeEqual(provided, meta.accessCode)) {
      return NextResponse.json(
        { error: "Kode Validator tidak valid. Hubungi Admin/Panitia sesi Anda." },
        { status: 403 }
      );
    }

    return NextResponse.json({
      ok: true,
      pin: meta.pin,
      accessGrantKey: meta.accessGrantKey,
      title: meta.title,
      organization: meta.organization,
    });
  } catch (err) {
    console.error("[POST /api/rooms/[pin]/verify-code]", err);
    return NextResponse.json({ error: "Gagal memverifikasi kode akses." }, { status: 500 });
  }
}
