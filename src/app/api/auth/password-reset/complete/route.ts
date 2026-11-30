import { createHash } from "node:crypto";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { z } from "zod";
import { hashPassword } from "@/lib/auth-utils";
import { prisma } from "@/lib/prisma";
import { consumeRateLimit, getClientIp } from "@/lib/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const TOKEN_COOKIE = "password-reset-token";
const passwordSchema = z.object({
  password: z.string().min(8, "Password must be at least 8 characters.")
    .refine((value) => new TextEncoder().encode(value).length <= 72, "Password must be 72 bytes or fewer."),
});

function jsonResponse(body: object, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

async function clearResetCookie() {
  const cookieStore = await cookies();
  cookieStore.set(TOKEN_COOKIE, "", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: "/api/auth/password-reset",
    maxAge: 0,
  });
}

export async function POST(request: Request) {
  const ip = getClientIp(request.headers.get("x-real-ip") ?? request.headers.get("x-forwarded-for") ?? undefined);

  try {
    if (!(await consumeRateLimit("password-reset-complete-ip", ip, 10, 15 * 60 * 1000))) {
      return jsonResponse({ error: "Too many attempts. Please try again later." }, 429);
    }

    const body: unknown = await request.json().catch(() => null);
    const parsed = passwordSchema.safeParse(body);
    if (!parsed.success) {
      return jsonResponse({ error: parsed.error.issues[0]?.message ?? "Enter a valid password." }, 400);
    }

    const cookieStore = await cookies();
    const token = cookieStore.get(TOKEN_COOKIE)?.value;
    if (!token) {
      await clearResetCookie();
      return jsonResponse({ error: "Your reset session is invalid or expired. Verify your account again." }, 400);
    }

    const tokenHash = createHash("sha256").update(token).digest("hex");
    const resetToken = await prisma.passwordResetToken.findFirst({
      where: { tokenHash, expiresAt: { gt: new Date() } },
      select: { id: true, userId: true },
    });
    if (!resetToken) {
      await clearResetCookie();
      return jsonResponse({ error: "Your reset session is invalid or expired. Verify your account again." }, 400);
    }

    const passwordHash = await hashPassword(parsed.data.password);
    const now = new Date();
    const updated = await prisma.$transaction(async (tx) => {
      const consumed = await tx.passwordResetToken.deleteMany({
        where: { id: resetToken.id, expiresAt: { gt: now } },
      });
      if (consumed.count !== 1) return false;

      await tx.user.update({
        where: { id: resetToken.userId },
        data: { passwordHash, updatedAt: now },
      });
      return true;
    });

    if (!updated) {
      await clearResetCookie();
      return jsonResponse({ error: "Your reset session is invalid or expired. Verify your account again." }, 400);
    }

    await clearResetCookie();
    return jsonResponse({ status: "password-updated" });
  } catch (error) {
    console.error("[PASSWORD_RESET_COMPLETE] Request failed:", error instanceof Error ? error.name : "UnknownError");
    return jsonResponse({ error: "Password reset is temporarily unavailable." }, 503);
  }
}
