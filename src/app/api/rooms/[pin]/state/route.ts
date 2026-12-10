import { NextRequest, NextResponse } from "next/server";
import { constantTimeEqual } from "@/lib/security";
import { getQuizStore } from "@/lib/store";

export const dynamic = "force-dynamic";

/**
 * High-fanout public state endpoint for 2,000+ concurrent participants.
 * Strictly gated by room-scoped `k=<accessGrantKey>` (derived from Admin's Kode Validator).
 * Because all 2,000 authorized participants share the exact same `k`, Vercel Edge CDN
 * caches `/api/rooms/[pin]/state?k=...` as a single cache entry (99.9% cache hit ratio).
 */
export async function GET(
  req: NextRequest,
  context: { params: Promise<{ pin: string }> }
) {
  try {
    const { pin } = await context.params;
    const cleanPin = pin.trim();
    if (!/^\d{6}$/.test(cleanPin)) {
      return NextResponse.json({ error: "Format PIN harus 6 digit angka." }, { status: 400 });
    }

    const store = getQuizStore();
    const meta = await store.getRoomMeta(cleanPin);
    if (!meta) {
      return NextResponse.json(
        { error: "Room tidak ditemukan atau sesi telah berakhir." },
        { status: 404, headers: { "Cache-Control": "no-store" } }
      );
    }

    const grantKey = req.nextUrl.searchParams.get("k")?.trim() || "";
    if (!grantKey || !constantTimeEqual(grantKey, meta.accessGrantKey)) {
      return NextResponse.json(
        { error: "Kode Validator diperlukan untuk mengakses sesi kuis ini." },
        { status: 403, headers: { "Cache-Control": "no-store" } }
      );
    }

    const state = await store.getPublicState(cleanPin);
    if (!state) {
      return NextResponse.json(
        { error: "Room tidak ditemukan." },
        { status: 404, headers: { "Cache-Control": "no-store" } }
      );
    }

    return NextResponse.json(state, {
      status: 200,
      headers: {
        "Cache-Control": "public, s-maxage=1, stale-while-revalidate=2",
        "X-Quiz-Version": String(state.version),
      },
    });
  } catch (err) {
    console.error("[GET /api/rooms/[pin]/state]", err);
    return NextResponse.json({ error: "Gagal memuat state room." }, { status: 500 });
  }
}
