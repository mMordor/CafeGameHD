import type { Metadata } from "next";
import ZombieArenaClient from "@/features/zombie-survival/ui/ZombieArenaClient";

export const metadata: Metadata = {
  title: "Zombie Arena | زامبی کشی",
  description: "بازی اول‌شخص بقا در برابر زامبی‌ها؛ در آرنا بجنگید و با سکه‌ها از کافه ارتقا بخرید.",
};

export default function ZombieSurvivalPage() {
  return <ZombieArenaClient />;
}
