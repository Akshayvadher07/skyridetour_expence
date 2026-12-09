import { redirect } from "next/navigation";
import { getDashboardData } from "@/server/actions/dashboard";
import { DashboardClient } from "@/components/dashboard/DashboardClient";
import { getAuthenticatedUser } from "@/lib/authorization";

export const dynamic = "force-dynamic";

export default async function AdminDashboardPage() {
  const user = await getAuthenticatedUser();
  if (!user || user.role !== "ADMIN") redirect("/dashboard");

  const result = await getDashboardData();
  if (!result.success) {
    return <p className="py-20 text-center text-[var(--muted-foreground)]">Failed to load dashboard data.</p>;
  }
  return <DashboardClient data={result.data} />;
}