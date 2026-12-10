import { NextRequest, NextResponse } from "next/server";
import { getQuizStore } from "@/lib/store";

export const dynamic = "force-dynamic";

/**
 * High-fanout public state endpoint for 2,000+ concurrent participants.
 * Uses Vercel Edge CDN micro-caching (s-maxage=1, stale-while-revalidate=2)
 * so 2,000 polling clients collapse into ~1-2 origin hits/sec.
 * Correct answers are strictly stripped during QUESTION phase.
 */
export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ pin: string }> }
) {
  try {
    const { pin } = await context.params;
    const cleanPin = pin.trim();
    if (!/^\d{6}$/.test(cleanPin)) {
      return NextResponse.json({ error: "Format PIN harus 6 digit angka." }, { status: 400 });
    }

    const store = getQuizStore();
    const state = await store.getPublicState(cleanPin);
    if (!state) {
      return NextResponse.json(
        { error: "Room tidak ditemukan atau sesi telah berakhir." },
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
