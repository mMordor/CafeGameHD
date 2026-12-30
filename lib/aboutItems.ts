// Data for the About page carousel. Each item has exactly this shape:
//
//   about_item : { id: number, title: string, desc: string, img_small: string, img_big: string }
//
// img_small is shown on the card while it sits on the side of the arc; img_big replaces it
// (cross-fade) when the card reaches the center. Paths are relative to /public.
// To use real photos, drop the files in public/images/about and change the paths below.
//
// The texts are built from the LIVE tiers (names, specs, number of devices: managed in the dashboard)
// and the live café menu, so the page never says anything the admin has not entered.
import { DEFAULT_TIERS } from "./config";
import type { Tier } from "./config";
import { toPersianDigits } from "./format";
import { MENU } from "./menu";
import type { MenuCategory } from "./menu";

export type about_item = {
  id: number;
  title: string;
  desc: string;
  img_small: string;
  img_big: string;
};

const img = (n: number) => ({ img_small: `/images/about/${n}small.jpg`, img_big: `/images/about/${n}big.jpg` });

const tierDesc = (t: Tier) => {
  const specs = t.specs.map((s) => `${s.label} ${s.value}`).join("، ");
  const capacity = `ظرفیت ${toPersianDigits(t.seats)} ${t.unitFa}.`;
  return specs ? `${specs}. ${capacity}` : `${t.description || t.nameFa}. ${capacity}`;
};

// Photos: the first PC tier uses 1, a second one 2, consoles 3, the hot-drinks card 4.
export function buildAboutItems(tiers: Tier[], menu: MenuCategory[]): about_item[] {
  const items: Omit<about_item, "id">[] = [];
  let pcs = 0;
  for (const t of tiers.filter((x) => x.active)) {
    const photo = t.kind === "console" ? 3 : ++pcs === 2 ? 2 : 1;
    items.push({ title: t.nameFa, desc: tierDesc(t), ...img(photo) });
  }
  const hot = menu.find((c) => c.id === "hot");
  if (hot && hot.items.length > 0) {
    items.push({ title: "نوشیدنی‌های گرم", desc: `${hot.items.map((i) => i.name).join("، ")}.`, ...img(4) });
  }
  return items.map((it, i) => ({ id: i + 1, ...it }));
}

// Built from the default tiers and menu: what a fresh installation shows (also used by the tests).
export const about_items: about_item[] = buildAboutItems(DEFAULT_TIERS, MENU);
