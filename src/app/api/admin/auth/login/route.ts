import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  ADMIN_COOKIE_NAME,
  createAdminSessionToken,
  validateAdminCredentials,
} from "@/lib/admin-auth";
import { checkRateLimit } from "@/lib/security";

export const dynamic = "force-dynamic";

const LoginSchema = z.object({
  username: z.string().min(1).max(64),
  password: z.string().min(1).max(128),
});

export async function POST(req: NextRequest) {
  try {
    const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
    if (!checkRateLimit(`admin-login:${ip}`, 15, 60_000)) {
      return NextResponse.json(
        { error: "Terlalu banyak percobaan login. Tunggu 1 menit." },
        { status: 429 }
      );
    }

    const body = await req.json();
    const parsed = LoginSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Username dan password wajib diisi." }, { status: 400 });
    }

    const ok = validateAdminCredentials(parsed.data.username, parsed.data.password);
    if (!ok) {
      return NextResponse.json({ error: "Kredensial Admin tidak valid." }, { status: 401 });
    }

    const token = await createAdminSessionToken(parsed.data.username.trim());
    const res = NextResponse.json({ ok: true, username: parsed.data.username.trim() });
    res.cookies.set(ADMIN_COOKIE_NAME, token, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 60 * 60 * 24,
    });
    return res;
  } catch {
    return NextResponse.json({ error: "Gagal memproses login." }, { status: 500 });
  }
}
