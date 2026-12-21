import { NextRequest, NextResponse } from "next/server";
import { verifyAdminRequest } from "@/lib/admin-auth";
import { getQuizStore } from "@/lib/store";
import { normalizeAngle, type WheelWinnerLog } from "@/lib/wheel";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const auth = await verifyAdminRequest(req);
  if (!auth.ok) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = (await req.json()) as {
      spinId?: string;
      mode?: "continue" | "remove";
    };
    const mode = body.mode === "remove" ? "remove" : "continue";

    const store = getQuizStore();
    const current = await store.getWheelLiveState();

    if (!current.activeSpin) {
      // Idempotent: already resolved
      return NextResponse.json(
        { state: current, serverTime: Date.now(), alreadyResolved: true },
        { status: 200, headers: { "Cache-Control": "no-store" } }
      );
    }

    if (body.spinId && body.spinId !== current.activeSpin.spinId) {
      return NextResponse.json(
        { state: current, serverTime: Date.now(), alreadyResolved: true },
        { status: 200, headers: { "Cache-Control": "no-store" } }
      );
    }

    const part = current.activeSpin.winnerSnapshot;
    const drawnAtIso = new Date().toISOString();
    const roundNumber = current.history.length + 1;

    const logEntry: WheelWinnerLog = {
      id: `win-${current.activeSpin.spinId}`,
      roundNumber,
      participantId: part.id,
      participantName: part.name,
      employeeId: part.employeeId,
      department: part.department,
      company: part.company,
      color: part.color,
      drawnAt: drawnAtIso,
    };

    const alreadyLogged = current.history.some((h) => h.id === logEntry.id);
    const nextHistory = alreadyLogged ? current.history : [logEntry, ...current.history];

    const nextParticipants =
      mode === "remove"
        ? current.participants.filter((p) => p.id !== part.id)
        : current.participants.map((p) => {
            if (p.id !== part.id) return p;
            const nextTickets = Math.max(0, p.tickets - 1);
            const shouldDisable = current.settings.autoRemoveWinner && nextTickets <= 0;
            return {
              ...p,
              tickets: nextTickets,
              enabled: shouldDisable ? false : p.enabled,
            };
          });

    const updated = await store.saveWheelLiveState({
      ...current,
      participants: nextParticipants,
      history: nextHistory,
      currentRotation: normalizeAngle(current.activeSpin.targetRotation),
      activeSpin: null,
      version: current.version + 1,
      updatedAt: Date.now(),
    });

    return NextResponse.json(
      { state: updated, winnerLog: logEntry, serverTime: Date.now() },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    console.error("[POST /api/admin/wheel/resolve-winner]", err);
    return NextResponse.json({ error: "Gagal memproses hasil pemenang." }, { status: 500 });
  }
}
