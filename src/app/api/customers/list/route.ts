// src/app/api/customers/list/route.ts
// Returns distinct inline customer names & phones from recent trips for optional autocompletion

import { NextResponse } from "next/server";
import { prisma }       from "@/lib/prisma";
import { canManageBusiness, getAuthenticatedUser, getOwnerDataScope } from "@/lib/authorization";

function jsonResponse(body: object, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

export async function GET() {
  try {
    const user = await getAuthenticatedUser();
    if (!user) return jsonResponse({ error: "Unauthorized" }, 401);
    if (!canManageBusiness(user)) {
      return jsonResponse({ error: "Forbidden" }, 403);
    }

    const trips = await prisma.trip.findMany({
      where: getOwnerDataScope(user),
      select: { customerName: true, customerPhone: true },
      distinct: ["customerPhone"],
      orderBy: { date: "desc" },
      take: 100,
    });
    const customers = trips.map((t) => ({
      name:  t.customerName,
      phone: t.customerPhone,
    }));
    return jsonResponse({ data: customers });
  } catch (error) {
    console.error("[customers/list]", error);
    return jsonResponse({ error: "Failed to fetch customers." }, 500);
  }
}
