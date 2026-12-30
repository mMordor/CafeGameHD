"use client"

import Footer from "@/components/Footer";
import Navbar from "@/components/Navbar";
import { usePathname } from "next/navigation";

export default function PublicLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname()
  const islandingpage = pathname === "/"
  return (

    <>
      {!islandingpage && <Navbar />}
      <main id="main">{children}</main>
      {!islandingpage && <Footer />}
    </>
  );
}
