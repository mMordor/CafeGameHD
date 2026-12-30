import { redirect } from "next/navigation";
import AdminDashboard from "@/components/admin/AdminDashboard";
import TiersHydrator from "@/components/TiersHydrator";
import { readSession } from "@/lib/auth";
import { allTiers } from "@/lib/config";
import { ensureTiers } from "@/lib/storage/tierRegistry";

export const dynamic = "force-dynamic";

// Server-side gate: nobody without a valid, current session ever receives the dashboard.
export default async function AdminPage() {
  const session = readSession();
  if (!session) redirect("/admin/login");
  // The dashboard shows device names and prices: use the live tiers (falls back to the defaults if the
  // database is unreachable, the dashboard's own requests then report the problem).
  await ensureTiers().catch(() => undefined);
  return (
    <>
      <TiersHydrator tiers={allTiers()} />
      <AdminDashboard user={session.user} role={session.role} />
    </>
  );
}
