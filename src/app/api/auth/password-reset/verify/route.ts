import { createHash, randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { consumeRateLimit, getClientIp } from "@/lib/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const TOKEN_COOKIE = "password-reset-token";
const TOKEN_TTL_SECONDS = 15 * 60;
const verifySchema = z.object({
  email: z.string().trim().email().max(254),
  phone: z.string().trim().min(7).max(32),
});

function jsonResponse(body: object, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

function normalizePhone(phone: string): string {
  return phone.replace(/\D/g, "");
}

export async function POST(request: Request) {
  const ip = getClientIp(request.headers.get("x-real-ip") ?? request.headers.get("x-forwarded-for") ?? undefined);

  try {
    if (!(await consumeRateLimit("password-reset-verify-ip", ip, 10, 15 * 60 * 1000))) {
      return jsonResponse({ error: "Too many attempts. Please try again later." }, 429);
    }

    const body: unknown = await request.json().catch(() => null);
    const parsed = verifySchema.safeParse(body);
    if (!parsed.success) {
      return jsonResponse({ error: "Account details could not be verified." }, 400);
    }

    const email = parsed.data.email.toLowerCase();
    const phone = normalizePhone(parsed.data.phone);
    if (phone.length < 7 || phone.length > 20) {
      return jsonResponse({ error: "Account details could not be verified." }, 400);
    }

    if (!(await consumeRateLimit("password-reset-verify-email", email, 5, 15 * 60 * 1000))) {
      return jsonResponse({ error: "Too many attempts. Please try again later." }, 429);
    }

    const user = await prisma.user.findFirst({
      where: { email: { equals: email, mode: "insensitive" } },
      select: { id: true, phone: true },
    });

    if (!user || !user.phone || normalizePhone(user.phone) !== phone) {
      return jsonResponse({ error: "Account details could not be verified." }, 400);
    }

    const token = randomBytes(32).toString("base64url");
    const tokenHash = createHash("sha256").update(token).digest("hex");
    const expiresAt = new Date(Date.now() + TOKEN_TTL_SECONDS * 1000);

    await prisma.$transaction([
      prisma.passwordResetToken.deleteMany({ where: { userId: user.id } }),
      prisma.passwordResetToken.create({
        data: { tokenHash, userId: user.id, expiresAt },
        select: { id: true },
      }),
    ]);

    const response = jsonResponse({ status: "verified" });
    response.cookies.set(TOKEN_COOKIE, token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "strict",
      path: "/api/auth/password-reset",
      maxAge: TOKEN_TTL_SECONDS,
    });
    return response;
  } catch (error) {
    console.error("[PASSWORD_RESET_VERIFY] Request failed:", error instanceof Error ? error.name : "UnknownError");
    return jsonResponse({ error: "Password reset is temporarily unavailable." }, 503);
  }
}
