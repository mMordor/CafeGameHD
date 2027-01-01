import type { Metadata } from "next";
import localFont from "next/font/local";
import "./globals.css";
import CustomCursor from "@/components/CustomCursor";
import InitialLoading from "@/components/InitialLoading";

// Fonts are SELF-HOSTED (app/fonts, SIL Open Font License): nothing is downloaded from Google when the site is
// built or opened, so the fonts work on any network (including ones where Google Fonts is blocked or slow).
// Vazirmatn: Persian body font, one variable file (weights 100-900) covering Persian, Arabic and Latin.
// Galada: English display headings only.
const vazir = localFont({
  src: "./fonts/Vazirmatn-Variable.woff2",
  weight: "100 900",
  style: "normal",
  variable: "--font-vazir",
  display: "swap",
  fallback: ["Tahoma", "Arial", "sans-serif"],
});
const galada = localFont({
  src: "./fonts/Galada-Latin.woff2",
  weight: "400",
  style: "normal",
  variable: "--font-galada",
  display: "swap",
  fallback: ["cursive"],
});

export const metadata: Metadata = {
  title: "Caffe HD | رزرو سیستم و کنسول",
  description: "مشخصات دقیق سیستم‌های گیمینگ و کنسول PS5 را ببینید و جای خود را آنلاین رزرو کنید.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="fa" dir="rtl" className={`${vazir.variable} ${galada.variable}`}>
      <meta name="enamad" content="78078666"/>
      <body>
        <CustomCursor/>
        <InitialLoading />
        {children}
      </body>
    </html>
  );
}
