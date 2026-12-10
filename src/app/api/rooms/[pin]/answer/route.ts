import { NextRequest, NextResponse } from "next/server";
import { SubmitAnswerBodySchema, checkRateLimit, verifySessionToken } from "@/lib/security";
import { getQuizStore } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function POST(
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
      return NextResponse.json({ error: "Sesi peserta tidak valid. Silakan join ulang." }, { status: 401 });
    }

    if (!checkRateLimit(`ans:${cleanPin}:${session.sub}`, 60, 60_000)) {
      return NextResponse.json({ error: "Terlalu banyak pengiriman jawaban." }, { status: 429 });
    }

    const body = await req.json();
    const parsed = SubmitAnswerBodySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Format jawaban tidak valid." }, { status: 400 });
    }

    const store = getQuizStore();
    const result = await store.submitAnswer({
      pin: cleanPin,
      playerId: session.sub,
      questionIndex: parsed.data.questionIndex,
      selectedOptionIds: parsed.data.selectedOptionIds,
      textAnswer: parsed.data.textAnswer,
      tabSwitches: parsed.data.tabSwitches,
      clientElapsedMs: parsed.data.clientElapsedMs,
    });

    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: result.status || 400 });
    }

    // In LIVE mode, never leak correctness before REVEAL phase
    return NextResponse.json({
      ok: true,
      alreadyAnswered: Boolean(result.alreadyAnswered),
      feedback: result.showFeedback && result.record
        ? {
            isCorrect: result.record.isCorrect,
            pointsEarned: result.record.pointsEarned,
          }
        : undefined,
    });
  } catch (err) {
    console.error("[POST /api/rooms/[pin]/answer]", err);
    return NextResponse.json({ error: "Gagal mengirim jawaban." }, { status: 500 });
  }
}
