// After an admin change (gamenet content, café menu, tiers), drop Next's cached copies of the pages that show it.
// next/cache is imported lazily and failures are swallowed: outside a Next server (unit tests,
// scripts) there is nothing to revalidate.
export async function revalidateGamenet(): Promise<void> {
  try {
    const { revalidatePath } = await import("next/cache");
    for (const path of ["/gamenet", "/cafe", "/reserve", "/about"]) revalidatePath(path);
  } catch {
    /* not running inside Next */
  }
}
