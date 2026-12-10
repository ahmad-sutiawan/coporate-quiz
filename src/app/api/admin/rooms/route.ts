import { NextRequest, NextResponse } from "next/server";
import { verifyAdminRequest } from "@/lib/admin-auth";
import { getQuizStore } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const admin = await verifyAdminRequest(req);
  if (!admin.ok) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const store = getQuizStore();
  const rooms = await store.listActiveRooms();
  return NextResponse.json(
    { rooms, adapter: store.adapterName },
    { headers: { "Cache-Control": "no-store" } }
  );
}
