// src/app/(dashboard)/settings/page.tsx
import { getSettings } from "@/server/actions/settings";
import { SettingsClient } from "@/components/settings/SettingsClient";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const result = await getSettings();
  if (!result.success) {
    return <p className="py-20 text-center text-[var(--muted-foreground)]">{result.error}</p>;
  }
  return <SettingsClient initialSettings={result.data} />;
}
