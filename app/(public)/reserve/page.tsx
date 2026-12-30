import ReserveExperience from "@/components/reserve/ReserveExperience";
import TiersHydrator from "@/components/TiersHydrator";
import { allTiers } from "@/lib/config";
import { getDaypassStore } from "@/lib/storage";
import { ensureTiers } from "@/lib/storage/tierRegistry";

// Prices, the number of devices and the specs are edited in the admin dashboard: render on every request.
export const dynamic = "force-dynamic";

export default async function ReservePage() {
  try {
    await ensureTiers();
  } catch (e) {
    console.error(`[reserve] tiers unavailable: ${e instanceof Error ? e.message : String(e)}`);
    return (
      <p className="max-w-3xl mx-auto px-6 py-40 text-center" style={{ color: "var(--fg-muted, #888)" }}>
        اطلاعات رزرو موقتاً در دسترس نیست. لطفاً کمی بعد دوباره تلاش کنید.
      </p>
    );
  }
  // The daypass button shows only when the admin has defined at least one active package.
  const daypass = (await getDaypassStore().list({ activeOnly: true }).catch(() => [])).length > 0;
  return (
    <>
      <TiersHydrator tiers={allTiers()} />
      <ReserveExperience daypass={daypass} />
    </>
  );
}
