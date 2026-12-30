// Read side of the café page: the live menu from the database (items and prices are managed in the
// admin dashboard). Server only.
import { buildMenu } from "./menu";
import type { MenuCategory, MenuRow } from "./menu";
import { getContentStore } from "./storage";

export async function getMenu(): Promise<MenuCategory[]> {
  const rows = await getContentStore().list("menu", { activeOnly: true });
  return buildMenu(
    rows.map((r) => ({
      id: r.id,
      category: String(r.category),
      name: String(r.name),
      price: Number(r.price),
      description: String(r.description ?? ""),
    })) satisfies MenuRow[]
  );
}

// null = the database could not be reached (the page shows a notice instead of wrong prices).
export async function getMenuSafe(): Promise<MenuCategory[] | null> {
  try {
    return await getMenu();
  } catch (e) {
    console.error(`[cafe] menu unavailable: ${e instanceof Error ? e.message : String(e)}`);
    return null;
  }
}
