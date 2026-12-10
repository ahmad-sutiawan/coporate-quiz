import { NextRequest, NextResponse } from "next/server";
import { verifyAdminRequest } from "@/lib/admin-auth";
import { sha256Hex, verifySessionToken } from "@/lib/security";
import { getQuizStore } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ pin: string }> }
) {
  try {
    const { pin } = await context.params;
    const cleanPin = pin.trim();

    const adminCheck = await verifyAdminRequest(req);
    const store = getQuizStore();
    if (!adminCheck.ok) {
      const authHeader = req.headers.get("authorization");
      const token = authHeader?.startsWith("Bearer ") ? authHeader.slice(7) : null;
      const session = await verifySessionToken(token);
      if (!session || session.role !== "HOST" || session.pin !== cleanPin) {
        return NextResponse.json({ error: "Akses Host tidak valid." }, { status: 401 });
      }
      const meta = await store.getRoomMeta(cleanPin);
      if (!meta || (await sha256Hex(token!)) !== meta.hostTokenHash) {
        return NextResponse.json({ error: "Akses Host ditolak." }, { status: 403 });
      }
    }

    const exportData = await store.exportFullSession(cleanPin);
    if (!exportData) {
      return NextResponse.json({ error: "Data sesi tidak ditemukan." }, { status: 404 });
    }

    return NextResponse.json(exportData, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    console.error("[GET /api/rooms/[pin]/export]", err);
    return NextResponse.json({ error: "Gagal mengekspor data sesi." }, { status: 500 });
  }
}
