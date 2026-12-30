import type { Metadata } from "next";
import CafeExperience from "@/components/cafe/CafeExperience";
import { getMenuSafe } from "@/lib/cafeMenu";
import "./cafe.css";

export const metadata: Metadata = {
  title: "منوی کافه | GameZone",
  description: "نوشیدنی‌های سرد، نوشیدنی‌های گرم و غذاها و تنقلات کافه GameZone.",
};

// Items and prices are edited in the admin dashboard: render on every request.
export const dynamic = "force-dynamic";

export default async function CafePage() {
  const menu = await getMenuSafe();
  if (!menu || menu.length === 0) {
    return (
      <p className="max-w-3xl mx-auto px-6 py-40 text-center" style={{ color: "var(--fg-muted, #888)" }}>
        {menu ? "منوی کافه هنوز تکمیل نشده است." : "منوی کافه موقتاً در دسترس نیست. لطفاً کمی بعد دوباره تلاش کنید."}
      </p>
    );
  }
  return <CafeExperience menu={menu} />;
}
