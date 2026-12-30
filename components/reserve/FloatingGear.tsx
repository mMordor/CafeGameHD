import { Glyph, GLYPH_KINDS } from "../Glyphs";
import { TIERS, getTier } from "@/lib/config";
import type { TierId } from "@/lib/config";

// Decorative floating gear. Positions/sizes come from the .b1 ... .b9 CSS classes.
// The glyph set rotates when the tier changes, so the swap is visible during the implode/explode.
const CONSOLE_GEAR = ["controller", "headset", "controller", "chip", "headset", "controller", "chip", "controller", "headset"] as const;

export const kindFor = (tier: TierId, slot: number) => {
  if (getTier(tier).kind === "console") return CONSOLE_GEAR[slot % CONSOLE_GEAR.length];
  // Each PC tier starts the glyph cycle at a different place, so the swap is visible when switching.
  const shift = Math.max(0, TIERS.findIndex((t) => t.id === tier)) * 3;
  return GLYPH_KINDS[(slot + shift) % GLYPH_KINDS.length];
};

export default function FloatingGear({ slots, tier }: { slots: number[]; tier: TierId }) {
  return (
    <>
      {slots.map((slot) => (
        <div key={slot} className={`berry b${slot + 1}`}>
          <Glyph kind={kindFor(tier, slot)} />
        </div>
      ))}
    </>
  );
}
