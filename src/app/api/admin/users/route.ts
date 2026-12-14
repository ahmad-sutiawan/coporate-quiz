import { NextRequest, NextResponse } from "next/server";
import { getAdminCredentials, verifyAdminRequest } from "@/lib/admin-auth";
import { CreateAdminUserSchema, checkRateLimit, hashPassword } from "@/lib/security";
import { getQuizStore } from "@/lib/store";
import type { AdminUserPublic } from "@/types/quiz";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const admin = await verifyAdminRequest(req);
  if (!admin.ok) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const store = getQuizStore();
  const extraAdmins = await store.listAdminUsers();
  const envCreds = getAdminCredentials();

  const superAdmin: AdminUserPublic = {
    username: envCreds.username,
    displayName: "Super Admin (.env)",
    role: "SUPER_ADMIN",
    createdBy: "system",
    createdAt: 0,
  };

  return NextResponse.json(
    {
      currentUsername: admin.username,
      users: [superAdmin, ...extraAdmins],
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}

export async function POST(req: NextRequest) {
  try {
    const admin = await verifyAdminRequest(req);
    if (!admin.ok || !admin.username) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
    if (!checkRateLimit(`admin-users:${ip}`, 20, 60_000)) {
      return NextResponse.json({ error: "Terlalu banyak permintaan. Coba lagi sebentar." }, { status: 429 });
    }

    const body = await req.json();
    const parsed = CreateAdminUserSchema.safeParse(body);
    if (!parsed.success) {
      const msg = parsed.error.issues[0]?.message || "Data akun admin tidak valid.";
      return NextResponse.json({ error: msg }, { status: 400 });
    }

    const envCreds = getAdminCredentials();
    if (parsed.data.username.toLowerCase() === envCreds.username.toLowerCase()) {
      return NextResponse.json(
        { error: `Username "${parsed.data.username}" sudah digunakan oleh Super Admin.` },
        { status: 409 }
      );
    }

    const passwordHash = await hashPassword(parsed.data.password);
    const store = getQuizStore();
    const res = await store.createAdminUser({
      username: parsed.data.username,
      displayName: parsed.data.displayName,
      passwordHash,
      createdBy: admin.username,
    });

    if (!res.ok) {
      return NextResponse.json({ error: res.error }, { status: 409 });
    }

    return NextResponse.json({ ok: true, user: res.user }, { status: 201 });
  } catch (err) {
    console.error("[POST /api/admin/users]", err);
    return NextResponse.json({ error: "Gagal membuat akun admin baru." }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const admin = await verifyAdminRequest(req);
    if (!admin.ok || !admin.username) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
    if (!checkRateLimit(`admin-users:${ip}`, 20, 60_000)) {
      return NextResponse.json({ error: "Terlalu banyak permintaan. Coba lagi sebentar." }, { status: 429 });
    }

    const target = req.nextUrl.searchParams.get("username")?.trim().toLowerCase() || "";
    if (!target) {
      return NextResponse.json({ error: "Parameter username wajib diisi." }, { status: 400 });
    }

    const envCreds = getAdminCredentials();
    if (target === envCreds.username.toLowerCase()) {
      return NextResponse.json({ error: "Akun Super Admin (.env) tidak dapat dihapus." }, { status: 403 });
    }

    if (target === admin.username.toLowerCase()) {
      return NextResponse.json(
        { error: "Anda tidak dapat menghapus akun yang sedang digunakan untuk login." },
        { status: 400 }
      );
    }

    const store = getQuizStore();
    const res = await store.deleteAdminUser(target);
    if (!res.ok) {
      return NextResponse.json({ error: res.error }, { status: 404 });
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("[DELETE /api/admin/users]", err);
    return NextResponse.json({ error: "Gagal menghapus akun admin." }, { status: 500 });
  }
}
