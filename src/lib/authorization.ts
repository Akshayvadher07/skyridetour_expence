import { getServerSession } from "next-auth";
import type { Prisma, UserRole } from "@prisma/client";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

export interface AuthenticatedUser {
  id: string;
  role: UserRole;
  name: string;
  email: string;
  phone: string | null;
}

export async function getAuthenticatedUser(): Promise<AuthenticatedUser | null> {
  const session = await getServerSession(authOptions);
  const id = session?.user?.id;
  if (!id) return null;

  const user = await prisma.user.findUnique({
    where: { id },
    select: { id: true, role: true, name: true, email: true, phone: true },
  });

  return user ?? null;
}

export function getOwnerDataScope(
  user: AuthenticatedUser
): { ownerId?: string } {
  return user.role === "ADMIN" ? {} : { ownerId: user.id };
}

export function getTripDataScope(user: AuthenticatedUser): Prisma.TripWhereInput {
  if (user.role === "ADMIN") return {};
  if (user.role === "CLIENT") return { clientId: user.id };
  return { ownerId: user.id };
}

export function canManageBusiness(user: AuthenticatedUser): boolean {
  return user.role === "ADMIN" || user.role === "OWNER";
}
