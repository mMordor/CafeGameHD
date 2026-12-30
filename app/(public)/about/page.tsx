import type { Metadata } from "next";
import Link from "next/link";
import AboutShowcase from "@/components/about/AboutShowcase";
import { buildAboutItems } from "@/lib/aboutItems";
import { getMenuSafe } from "@/lib/cafeMenu";
import { SITE, allTiers } from "@/lib/config";
import { formatHour } from "@/lib/format";
import { MENU } from "@/lib/menu";
import { CONTACT } from "@/lib/siteContent";
import { ensureTiers } from "@/lib/storage/tierRegistry";
import "./about.css";

export const metadata: Metadata = {
  title: "درباره ما | GameZone",
  description: "با سیستم‌های گیمینگ، کنسول و کافه GameZone آشنا شوید.",
};

// Names, specs and the number of devices come from the dashboard: render on every request.
export const dynamic = "force-dynamic";

export default async function AboutPage() {
  // The page is informational: if the database is down it falls back to the built-in defaults.
  await ensureTiers().catch(() => undefined);
  const aboutItems = buildAboutItems(allTiers(), (await getMenuSafe()) ?? MENU);
  const hasContact = CONTACT.address || CONTACT.phone || CONTACT.instagram || CONTACT.mapUrl;

  return (
    <div className="ab-page">
      <AboutShowcase items={aboutItems} />

      <section className="ab-info" aria-labelledby="ab-info-title">
        <h2 id="ab-info-title">اطلاعات و رزرو</h2>
        <ul>
          <li>
            ساعات رزرو آنلاین: {formatHour(SITE.openHour)} تا {formatHour(SITE.closeHour)}
          </li>
          {CONTACT.address && <li>نشانی: {CONTACT.address}</li>}
          {CONTACT.phone && (
            <li>
              تلفن: <a href={`tel:${CONTACT.phone}`} className="ltr">{CONTACT.phone}</a>
            </li>
          )}
          {CONTACT.instagram && (
            <li>
              <a href={CONTACT.instagram} target="_blank" rel="noopener noreferrer">اینستاگرام</a>
            </li>
          )}
          {CONTACT.mapUrl && (
            <li>
              <a href={CONTACT.mapUrl} target="_blank" rel="noopener noreferrer">مسیریابی روی نقشه</a>
            </li>
          )}
          {!hasContact && <li className="ab-muted">نشانی و راه‌های تماس به‌زودی در همین بخش قرار می‌گیرد.</li>}
        </ul>
        <Link href="/reserve?reserve=1" className="ab-cta">
          رزرو کردن
        </Link>
      </section>
    </div>
  );
}
