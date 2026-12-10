import { NextRequest, NextResponse } from "next/server";
import { verifySessionToken } from "@/lib/security";
import { getQuizStore } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ pin: string }> }
) {
  try {
    const { pin } = await context.params;
    const cleanPin = pin.trim();

    const authHeader = req.headers.get("authorization");
    const token = authHeader?.startsWith("Bearer ") ? authHeader.slice(7) : null;
    const session = await verifySessionToken(token);
    if (!session || session.role !== "PLAYER" || session.pin !== cleanPin) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const store = getQuizStore();
    const personal = await store.getPlayerPersonalState(cleanPin, session.sub);
    if (!personal) {
      return NextResponse.json({ error: "Data peserta tidak ditemukan." }, { status: 404 });
    }

    return NextResponse.json(personal, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    console.error("[GET /api/rooms/[pin]/me]", err);
    return NextResponse.json({ error: "Gagal mengambil data peserta." }, { status: 500 });
  }
}
