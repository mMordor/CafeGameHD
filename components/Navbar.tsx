"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { SITE } from "@/lib/config";
import Image from "next/image";
import logo from "@/public/images/Logo.png"

const LINKS = [
  { href: "/gamenet", label: "گیمنت" },
  { href: "/cafe", label: "کافه" },
  { href: "/reserve", label: "رزرو" },
  { href: "/about", label: "درباره ما" },
  { href: "/games/zombie-survival", label: "زامبی کشی" },
];

export default function Navbar() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false); // phone menu
  let isReservePage = true

  // The phone menu closes when the page changes, on Escape and on a tap outside the header.
  useEffect(() => setOpen(false), [pathname]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    const onDown = (e: PointerEvent) => {
      if (!(e.target as Element).closest?.(".site-nav")) setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", onDown);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerdown", onDown);
    };
  }, [open]);

  return (
    <header className="site-nav">
      <Link href="/" className="brand" aria-label={`${SITE.name}، صفحه اصلی`}>
        <Image src={logo} alt="Cafe HD" className="w-[50px] h-[50px]"/>
        <span className="brand-name mt-1">{SITE.name}</span>
      </Link>
      <nav id="site-nav-menu" className={`nav-glass${open ? " open" : ""}`} aria-label="منوی اصلی">
        {LINKS.map((l) => {
          const active = pathname === l.href;
          return (
            <Link key={l.href} href={l.href} className={`nav-item${active ? " active" : ""}`} aria-current={active ? "page" : undefined} onClick={() => setOpen(false)}>
              {l.label}
            </Link>
          );
        })}
      </nav>

      <Link href="/reserve" className={`nav-cta ${isReservePage ? "hidden" : ""}`} scroll={false}>
        رزرو کردن
      </Link>

      <button
        type="button"
        className="nav-toggle"
        aria-label={open ? "بستن منو" : "باز کردن منو"}
        aria-expanded={open}
        aria-controls="site-nav-menu"
        onClick={() => setOpen((o) => !o)}
      >
        <span className="nav-toggle-bars" aria-hidden="true" />
      </button>
    </header>
  );
}
