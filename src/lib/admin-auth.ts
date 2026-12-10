import { cookies } from "next/headers";
import { NextRequest } from "next/server";
import { constantTimeEqual, signSessionToken, verifySessionToken } from "@/lib/security";

export const ADMIN_COOKIE_NAME = "bps_quiz_admin_session";
const ADMIN_SESSION_TTL = 60 * 60 * 24; // 24 hours

export function getAdminCredentials() {
  const username = (process.env.ADMIN_USERNAME || "admin").trim();
  const password = (process.env.ADMIN_PASSWORD || "BPSQuiz2026!").trim();
  if (process.env.NODE_ENV === "production" && password === "BPSQuiz2026!") {
    console.warn("[BPS QUIZ SECURITY] ADMIN_PASSWORD is using the default value. Please change it in .env!");
  }
  return { username, password };
}

export function validateAdminCredentials(username: string, password: string): boolean {
  const expected = getAdminCredentials();
  return (
    constantTimeEqual(username.trim(), expected.username) &&
    constantTimeEqual(password, expected.password)
  );
}

export async function createAdminSessionToken(username: string): Promise<string> {
  return signSessionToken({ role: "ADMIN", pin: "ADMIN", sub: username }, ADMIN_SESSION_TTL);
}

export async function verifyAdminRequest(req: NextRequest): Promise<{ ok: boolean; username?: string }> {
  const cookieToken = req.cookies.get(ADMIN_COOKIE_NAME)?.value;
  const payload = await verifySessionToken(cookieToken);
  if (!payload || payload.role !== "ADMIN") {
    return { ok: false };
  }
  return { ok: true, username: payload.sub };
}

export async function getServerAdminSession(): Promise<{ authenticated: boolean; username?: string }> {
  const cookieStore = await cookies();
  const token = cookieStore.get(ADMIN_COOKIE_NAME)?.value;
  const payload = await verifySessionToken(token);
  if (!payload || payload.role !== "ADMIN") {
    return { authenticated: false };
  }
  return { authenticated: true, username: payload.sub };
}
